// @vitest-environment node
/**
 * Issue 016 — the Arrivées Day guest list: only the current Day's
 * confirmed parties, grouped by Seating, with fields selected strictly per
 * Staff permission. Internal Notes are never returned, nothing leaks from
 * another Day or Event, and the Ticket lookup follows the same rules.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventDays, eventExtras, eventServices, eventSessions, guestNotes, reservationExtras, reservations } from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import { staffAccess, type StaffWho } from '../../src/lib/staff/access';
import { STARTING_STAFF_ROLES, type StaffPermission } from '../../src/lib/staff/permissions';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
}));

beforeEach(async () => {
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';
const NOTES = 'Notes internes : ne jamais fuiter 06 12 34 56 78';
const NOTE_SECRETE = 'Note admin secrète : ne jamais fuiter au portail Staff';

function accessFor(who: StaffWho, dates: string[], now: Date) {
	return staffAccess(who, dates, ZONE, now);
}

/** An Event with two Days, each with one Service and one Seating. */
async function seed(now: Date) {
	const today = dayOf(now, ZONE);
	const tomorrow = dayOf(new Date(now.getTime() + 24 * 3600 * 1000), ZONE);
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${today}T19:00:00Z`),
			endDate: new Date(`${today}T22:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
			internalNotes: NOTES,
		})
		.returning();
	const [otherEvent] = await testDb
		.insert(events)
		.values({
			titleEn: 'Other',
			titleFr: 'Autre',
			startDate: new Date(`${today}T19:00:00Z`),
			endDate: new Date(`${today}T22:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
			internalNotes: NOTES,
		})
		.returning();

	async function seatingFor(eventId: string, date: string, capacity: number | null) {
		const [day] = await testDb
			.insert(eventDays)
			.values({ eventId, date })
			.returning();
		const [service] = await testDb
			.insert(eventServices)
			.values({ dayId: day.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
			.returning();
		const [seating] = await testDb
			.insert(eventSessions)
			.values({
				eventId,
				serviceId: service.id,
				titleFr: `Service ${date}`,
				startTime: new Date(`${date}T19:00:00Z`),
				endTime: new Date(`${date}T21:00:00Z`),
				totalCapacity: capacity,
				availableCapacity: capacity,
			})
			.returning();
		return { day, service, seating };
	}

	const todaySeating = await seatingFor(event.id, today, 32);
	const tomorrowSeating = await seatingFor(event.id, tomorrow, null);
	const otherSeating = await seatingFor(otherEvent.id, today, null);

	async function reservation(
		seatingId: string,
		name: string,
		opts: {
			quantity?: number;
			status?: 'pending' | 'confirmed' | 'cancelled' | 'expired';
			balance?: number;
			phone?: string | null;
			dietary?: string | null;
			comp?: boolean;
			email?: string | null;
		} = {}
	) {
		const total = 2500 * (opts.quantity ?? 2);
		const [row] = await testDb
			.insert(reservations)
			.values({
				eventSessionId: seatingId,
				guestEmail:
					opts.email === undefined
						? `${name.toLowerCase().replace(/\s+/g, '.')}@example.com`
						: opts.email,
				guestName: name,
				guestPhone: opts.phone === undefined ? '06 11 22 33 44' : opts.phone,
				quantity: opts.quantity ?? 2,
				totalAmount: total,
				depositAmount: total - (opts.balance ?? 0),
				balanceAmount: opts.balance ?? 0,
				currency: 'EUR',
				status: opts.status ?? 'confirmed',
				accessToken: crypto.randomUUID().replace(/-/g, ''),
				expiresAt: new Date(now.getTime() + 3600 * 1000),
				dietaryRequirements: opts.dietary === undefined ? 'Végétarien' : opts.dietary,
				dietaryConsentAt: opts.dietary === undefined || opts.dietary ? now : null,
				isComp: opts.comp ?? false,
			})
			.returning();
		return row;
	}

	return { event, otherEvent, today, tomorrow, todaySeating, tomorrowSeating, otherSeating, reservation };
}

function leaks(data: unknown): boolean {
	const serialized = JSON.stringify(data);
	return serialized.includes(NOTES) || serialized.includes('internalNotes');
}

describe('day guest list', () => {
	it('shows only the current Day’s confirmed parties, grouped by Seating, with the guest-list fields only', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin', { quantity: 3, balance: 2000 });
		await s.reservation(s.todaySeating.seating.id, 'Bob Durand', { quantity: 2 });
		await s.reservation(s.todaySeating.seating.id, 'Annulée', { status: 'cancelled' });
		await s.reservation(s.todaySeating.seating.id, 'En attente', { status: 'pending' });
		await s.reservation(s.tomorrowSeating.seating.id, 'Demain Invité');
		await s.reservation(s.otherSeating.seating.id, 'Autre événement');

		const access = accessFor(
			{ kind: 'assignment', rolePermissions: ['guest_list'] },
			[s.today, s.tomorrow],
			now
		);
		const svc = await import('../../src/lib/server/services/day-guest-list');
		const list = await svc.getDayGuestList(access, s.event.id);

		expect(list).not.toBeNull();
		expect(list!.day).toBe(s.today);
		expect(list!.seatings).toHaveLength(1); // only today's Seating
		const seating = list!.seatings[0];
		expect(seating.id).toBe(s.todaySeating.seating.id);
		expect(seating.parties.map((p) => p.guestName).sort()).toEqual(['Alice Martin', 'Bob Durand']);
		expect(seating.booked).toBe(5);
		expect(seating.totalCapacity).toBe(32);

		// Exactly the guest-list fields, nothing more.
		expect(Object.keys(seating.parties[0]).sort()).toEqual(
			['arrived', 'balanceAmount', 'balanceSettledAmount', 'balanceSettledAt', 'balanceSettledByName', 'currency', 'giftCardPaidAtDoor', 'hasEmail', 'lastMovedAt', 'lastMovedByName', 'guestName', 'id', 'isComp', 'lastCheckInAt', 'origin', 'quantity', 'tags', 'visitNumber', 'extras', 'dietaryDeclared'].sort()
		);
		expect(leaks(list)).toBe(false);
	});

	it('Cuisine (dietary without guest list) gets only name, size and Dietary Requirements', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin', { quantity: 3, balance: 2000 });
		await s.reservation(s.tomorrowSeating.seating.id, 'Demain Invité');

		const access = accessFor(
			{ kind: 'assignment', rolePermissions: ['dietary'] },
			[s.today, s.tomorrow],
			now
		);
		const svc = await import('../../src/lib/server/services/day-guest-list');
		const list = await svc.getDayGuestList(access, s.event.id);

		expect(list).not.toBeNull();
		expect(list!.seatings).toHaveLength(1);
		const party = list!.seatings[0].parties[0];
		expect(Object.keys(party).sort()).toEqual(['dietaryRequirements', 'guestName', 'quantity'].sort());
		expect(party.dietaryRequirements).toBe('Végétarien');
		expect(party.guestPhone).toBeUndefined();
		expect(party.balanceAmount).toBeUndefined();
		expect(leaks(list)).toBe(false);
	});

	it('Cuisine reads a name beside a diet only, and still counts every guest', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin', { quantity: 3, dietary: 'Allergie au sésame' });
		await s.reservation(s.todaySeating.seating.id, 'Bob Durand', { quantity: 2, dietary: null });
		await s.reservation(s.todaySeating.seating.id, 'Chloé Petit', { quantity: 4, dietary: ' \n\t ' });
		const svc = await import('../../src/lib/server/services/day-guest-list');
		const read = async (permissions: StaffPermission[]) =>
			(await svc.getDayGuestList(
				accessFor({ kind: 'assignment', rolePermissions: permissions }, [s.today], now),
				s.event.id
			))!;

		const kitchen = await read(['dietary']);
		expect(kitchen.seatings[0].booked).toBe(9);
		expect(kitchen.seatings[0].parties.filter((party) => 'guestName' in party)).toEqual([
			{ guestName: 'Alice Martin', quantity: 3, dietaryRequirements: 'Allergie au sésame' },
		]);
		const sent = JSON.stringify(kitchen);
		expect(sent).not.toContain('Bob Durand');
		expect(sent).not.toContain('Chloé Petit');

		// With the guest list as well, nobody's name is kept back.
		const both = await read(['guest_list', 'dietary']);
		expect(both.seatings[0].parties.map((party) => party.guestName)).toEqual(['Alice Martin', 'Bob Durand', 'Chloé Petit']);
	});

	it('with each role, the diet is its text, the mark « declared », or nothing', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin', { dietary: 'Allergie au sésame' });
		await s.reservation(s.todaySeating.seating.id, 'Bob Durand', { dietary: null });
		await s.reservation(s.todaySeating.seating.id, 'Chloé Petit', { dietary: ' \n\t ' });
		const svc = await import('../../src/lib/server/services/day-guest-list');

		for (const role of STARTING_STAFF_ROLES) {
			const access = accessFor({ kind: 'assignment', rolePermissions: role.permissions }, [s.today], now);
			const list = await svc.getDayGuestList(access, s.event.id);
			if (!access.can('guest_list') && !access.can('dietary')) {
				expect(list, role.name).toBeNull();
				continue;
			}
			const [alice, bob, chloe] = list!.seatings[0].parties;
			if (access.can('dietary')) {
				expect(alice.dietaryRequirements, role.name).toBe('Allergie au sésame');
				for (const party of [alice, bob, chloe]) expect(party, role.name).not.toHaveProperty('dietaryDeclared');
			} else {
				expect([alice, bob, chloe].map((p) => p.dietaryDeclared), role.name).toEqual([true, false, false]);
				for (const party of [alice, bob, chloe]) {
					expect(party, role.name).not.toHaveProperty('dietaryRequirements');
				}
			}
		}

		// Without the guest list, no mark either: the permission asked for is that one.
		const contact = accessFor({ kind: 'assignment', rolePermissions: ['contact'] }, [s.today], now);
		const list = await svc.getDayGuestList(contact, s.event.id);
		expect(list!.seatings[0].parties[0]).not.toHaveProperty('dietaryDeclared');
		expect(JSON.stringify(list)).not.toContain('sésame');
	});

	it('the Cuisine role reads the Extras of each Seating, in the order they are sold, without whose they are', async () => {
		const now = new Date();
		const s = await seed(now);
		const [later] = await testDb
			.insert(eventSessions)
			.values({
				eventId: s.event.id,
				serviceId: s.todaySeating.service.id,
				startTime: new Date(`${s.today}T21:15:00Z`),
				endTime: new Date(`${s.today}T23:00:00Z`),
			})
			.returning();
		const extra = async (nameFr: string, position: number) => {
			const [row] = await testDb
				.insert(eventExtras)
				.values({ eventId: s.event.id, nameFr, nameEn: nameFr, priceAmount: 1800, unit: 'per_person', position })
				.returning();
			return row;
		};
		const cake = await extra('Gâteau', 1);
		const wine = await extra('Accord mets et vins', 0);
		async function bought(seatingId: string, guest: string, item: typeof wine, quantity: number, status?: 'cancelled') {
			const reservation = await s.reservation(seatingId, guest, { dietary: null, status });
			await testDb.insert(reservationExtras).values({
				reservationId: reservation.id,
				eventExtraId: item.id,
				nameFr: item.nameFr,
				nameEn: item.nameEn,
				unitPrice: 1800,
				unit: 'per_person',
				quantity,
			});
			return reservation;
		}
		const first = s.todaySeating.seating.id;
		const alice = await bought(first, 'Alice Martin', cake, 1);
		const bob = await bought(first, 'Bob Durand', wine, 2);
		const chloe = await bought(first, 'Chloé Petit', wine, 2);
		await bought(first, 'Annulée', wine, 7, 'cancelled');

		const cuisine = STARTING_STAFF_ROLES.find((r) => r.name === 'Cuisine')!;
		const access = accessFor({ kind: 'assignment', rolePermissions: cuisine.permissions }, [s.today], now);
		const svc = await import('../../src/lib/server/services/day-guest-list');
		const totals = async () =>
			(await svc.getDayGuestList(access, s.event.id))!.seatings.map((seating) =>
				(seating.extras ?? []).map((line) => `${line.nameFr} × ${line.quantity}`)
			);

		expect(await totals()).toEqual([['Accord mets et vins × 4', 'Gâteau × 1'], []]);
		const list = (await svc.getDayGuestList(access, s.event.id))!;
		for (const line of list.seatings[0].extras!) {
			expect(Object.keys(line).sort()).toEqual(['nameEn', 'nameFr', 'quantity', 'unit', 'unitPrice']);
		}
		for (const party of list.seatings[0].parties) {
			expect(Object.keys(party).sort()).toEqual(['dietaryRequirements', 'quantity']);
		}
		for (const { id } of [alice, bob, chloe]) expect(JSON.stringify(list)).not.toContain(id);

		// A quantity changed, a party moved, a booking cancelled.
		await testDb.update(reservationExtras).set({ quantity: 3 }).where(eq(reservationExtras.reservationId, bob.id));
		await testDb.update(reservations).set({ eventSessionId: later.id }).where(eq(reservations.id, chloe.id));
		await testDb.update(reservations).set({ status: 'cancelled' }).where(eq(reservations.id, alice.id));
		expect(await totals()).toEqual([['Accord mets et vins × 3'], ['Accord mets et vins × 2']]);
	});

	it('contact details appear only with that permission', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin', { phone: '06 99 88 77 66' });

		const svc = await import('../../src/lib/server/services/day-guest-list');
		const withContact = accessFor(
			{ kind: 'assignment', rolePermissions: ['guest_list', 'contact'] },
			[s.today, s.tomorrow],
			now
		);
		const list = await svc.getDayGuestList(withContact, s.event.id);
		const party = list!.seatings[0].parties[0];
		expect(party.guestPhone).toBe('06 99 88 77 66');
		expect(Object.keys(party).sort()).toEqual(
			['arrived', 'balanceAmount', 'balanceSettledAmount', 'balanceSettledAt', 'balanceSettledByName', 'currency', 'giftCardPaidAtDoor', 'hasEmail', 'lastMovedAt', 'lastMovedByName', 'guestEmail', 'guestName', 'guestPhone', 'id', 'isComp', 'lastCheckInAt', 'origin', 'quantity', 'tags', 'visitNumber', 'extras', 'dietaryDeclared'].sort()
		);

		const withoutContact = accessFor(
			{ kind: 'assignment', rolePermissions: ['guest_list'] },
			[s.today, s.tomorrow],
			now
		);
		const bare = await svc.getDayGuestList(withoutContact, s.event.id);
		expect(bare!.seatings[0].parties[0].guestPhone).toBeUndefined();
		expect(bare!.seatings[0].parties[0].guestEmail).toBeUndefined();
	});

	it('returns nothing outside a Day window', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin');

		const svc = await import('../../src/lib/server/services/day-guest-list');
		const outside = accessFor({ kind: 'admin' }, ['2100-01-01'], now);
		expect(await svc.getDayGuestList(outside, s.event.id)).toBeNull();
		expect(await svc.lookupTicket(outside, s.event.id, 'whatever')).toBeNull();
	});

	it('a Seating without capacity shows only the count', async () => {
		const now = new Date();
		const s = await seed(now);
		await s.reservation(s.tomorrowSeating.seating.id, 'Alice Martin');
		// The Day window is the later Day (tomorrow 00:00–06:00 is still
		// today's window too, so move `now` into tomorrow instead).
		const tomorrowEvening = new Date(`${s.tomorrow}T20:00:00Z`);
		const access = accessFor({ kind: 'admin' }, [s.today, s.tomorrow], tomorrowEvening);
		const svc = await import('../../src/lib/server/services/day-guest-list');
		const list = await svc.getDayGuestList(access, s.event.id);
		expect(list!.day).toBe(s.tomorrow);
		const seating = list!.seatings[0];
		expect(seating.totalCapacity).toBeNull();
		expect(seating.booked).toBe(2);
	});

	it('the Ticket lookup applies the same shaping and Day rule', async () => {
		const now = new Date();
		const s = await seed(now);
		const todayTicket = await s.reservation(s.todaySeating.seating.id, 'Alice Martin', { quantity: 4 });
		const tomorrowTicket = await s.reservation(s.tomorrowSeating.seating.id, 'Demain Invité');
		const otherTicket = await s.reservation(s.otherSeating.seating.id, 'Autre événement');
		const cancelled = await s.reservation(s.todaySeating.seating.id, 'Annulée', { status: 'cancelled' });

		const access = accessFor(
			{ kind: 'assignment', rolePermissions: ['guest_list', 'contact'] },
			[s.today, s.tomorrow],
			now
		);
		const svc = await import('../../src/lib/server/services/day-guest-list');

		const party = await svc.lookupTicket(access, s.event.id, todayTicket.accessToken);
		expect(party).not.toBeNull();
		expect(party!.guestName).toBe('Alice Martin');
		expect(Object.keys(party!).sort()).toEqual(
			['arrived', 'balanceAmount', 'balanceSettledAmount', 'balanceSettledAt', 'balanceSettledByName', 'currency', 'giftCardPaidAtDoor', 'hasEmail', 'lastMovedAt', 'lastMovedByName', 'guestEmail', 'guestName', 'guestPhone', 'id', 'isComp', 'lastCheckInAt', 'origin', 'quantity', 'tags', 'visitNumber', 'extras', 'dietaryDeclared'].sort()
		);

		// Another Day, another Event, a cancelled Ticket: all refused.
		expect(await svc.lookupTicket(access, s.event.id, tomorrowTicket.accessToken)).toBeNull();
		expect(await svc.lookupTicket(access, s.event.id, otherTicket.accessToken)).toBeNull();
		expect(await svc.lookupTicket(access, s.event.id, cancelled.accessToken)).toBeNull();
		expect(await svc.lookupTicket(access, s.event.id, 'no-such-token')).toBeNull();
		expect(leaks(party)).toBe(false);
	});

	it('adds each Guest’s tags and visit number, and never the note (issue 051)', async () => {
		const now = new Date();
		const s = await seed(now);
		// A Seating the day before, for the same Event.
		const yesterday = dayOf(new Date(now.getTime() - 24 * 3600 * 1000), ZONE);
		const [earlierDay] = await testDb
			.insert(eventDays)
			.values({ eventId: s.event.id, date: yesterday })
			.returning();
		const [earlierService] = await testDb
			.insert(eventServices)
			.values({ dayId: earlierDay.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
			.returning();
		const [earlierSeating] = await testDb
			.insert(eventSessions)
			.values({
				eventId: s.event.id,
				serviceId: earlierService.id,
				titleFr: 'Service veille',
				startTime: new Date(`${yesterday}T19:00:00Z`),
				endTime: new Date(`${yesterday}T21:00:00Z`)
			})
			.returning();

		// Alice: a confirmed visit yesterday, plus a pending and a cancelled one
		// that must not count.
		await s.reservation(earlierSeating.id, 'Alice Martin');
		await s.reservation(earlierSeating.id, 'Alice Martin', { status: 'pending' });
		await s.reservation(earlierSeating.id, 'Alice Martin', { status: 'cancelled' });
		// Another Event’s visit at the same time: not earlier, not counted.
		await s.reservation(s.otherSeating.seating.id, 'Alice Martin');
		// Another Event’s visit the day before: visits count across Events.
		const [otherEarlierDay] = await testDb
			.insert(eventDays)
			.values({ eventId: s.otherEvent.id, date: yesterday })
			.returning();
		const [otherEarlierService] = await testDb
			.insert(eventServices)
			.values({ dayId: otherEarlierDay.id, kind: 'lunch', defaultSeatingDurationMinutes: 120 })
			.returning();
		const [otherEarlierSeating] = await testDb
			.insert(eventSessions)
			.values({
				eventId: s.otherEvent.id,
				serviceId: otherEarlierService.id,
				titleFr: 'Autre veille',
				startTime: new Date(`${yesterday}T12:00:00Z`),
				endTime: new Date(`${yesterday}T14:00:00Z`)
			})
			.returning();
		await s.reservation(otherEarlierSeating.id, 'Alice Martin');
		// Today: Alice’s third visit, Bob’s first, Carol without an email.
		await s.reservation(s.todaySeating.seating.id, 'Alice Martin');
		await s.reservation(s.todaySeating.seating.id, 'Bob Durand');
		await s.reservation(s.todaySeating.seating.id, 'Carol Sansmail', { email: null });

		await testDb.insert(guestNotes).values({
			email: 'alice.martin@example.com',
			note: NOTE_SECRETE,
			tags: ['VIP', 'Panneau rouge']
		});

		const access = accessFor(
			{ kind: 'assignment', rolePermissions: ['guest_list', 'contact'] },
			[s.today, s.tomorrow],
			now
		);
		const svc = await import('../../src/lib/server/services/day-guest-list');
		const list = await svc.getDayGuestList(access, s.event.id);

		const byName = new Map(list!.seatings[0].parties.map((p) => [p.guestName, p]));
		expect(byName.get('Alice Martin')!.tags).toEqual(['VIP', 'Panneau rouge']);
		expect(byName.get('Alice Martin')!.visitNumber).toBe(3);
		expect(byName.get('Bob Durand')!.tags).toEqual([]);
		expect(byName.get('Bob Durand')!.visitNumber).toBe(1);
		// No email: no tags, no visit number.
		const carol = byName.get('Carol Sansmail')!;
		expect(carol.tags).toBeUndefined();
		expect(carol.visitNumber).toBeUndefined();

		// The Admin note never leaves the service.
		expect(leaks(list)).toBe(false);
		expect(JSON.stringify(list)).not.to.include(NOTE_SECRETE);

		// Without the contact details, tags and visits still show, and no email does.
		const door = accessFor({ kind: 'assignment', rolePermissions: ['guest_list'] }, [s.today, s.tomorrow], now);
		const doorList = await svc.getDayGuestList(door, s.event.id);
		const alice = doorList!.seatings[0].parties.find((p) => p.guestName === 'Alice Martin')!;
		expect(alice.tags).toEqual(['VIP', 'Panneau rouge']);
		expect(alice.visitNumber).toBe(3);
		expect(alice.guestEmail).toBeUndefined();
		// Only that an email can reach her.
		expect(alice.hasEmail).toBe(true);
	});
});

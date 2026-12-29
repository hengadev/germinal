// @vitest-environment node
/**
 * Issue 024 — each Seating's attendance once the Event is over.
 *
 * Booked, arrived, No-shows, Walk-ins and Comps per Seating, with Event
 * totals. Partial arrivals split between arrived and No-shows, undone
 * Check-ins never count, cancelled Reservations are ignored.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, giftCardLedger, giftCards, reservations, checkIns, payments } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
	},
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

afterAll(async () => {
	await closeTestDatabase();
});

async function seedEventWithTwoSeatings() {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Summer Table',
			titleFr: "Table d'été",
			descriptionEn: 'd',
			descriptionFr: 'd',
			startDate: new Date('2099-06-10'),
			endDate: new Date('2099-06-10'),
			locationEn: 'Paris',
			locationFr: 'Paris',
			visibility: 'public',
			depositType: 'fixed',
			depositValue: 2000,
		})
		.returning();

	const seating = async (start: string, end: string) => {
		const startTime = new Date(start);
		const endTime = new Date(end);
		const [row] = await testDb
			.insert(eventSessions)
			.values({
				eventId: event.id,
				serviceId: await seedServiceForSession(testDb, event.id, startTime, endTime, { priceAmount: 6500 }),
				startTime,
				endTime,
				totalCapacity: 40,
				availableCapacity: 40,
				published: true,
			})
			.returning();
		return row;
	};

	const lunch = await seating('2099-06-10T12:00:00Z', '2099-06-10T13:15:00Z');
	const dinner = await seating('2099-06-10T19:00:00Z', '2099-06-10T21:00:00Z');
	return { event, lunch, dinner };
}

let seq = 0;
async function seedReservation(
	sessionId: string,
	values: {
		guestName: string;
		quantity?: number;
		status?: 'pending' | 'confirmed' | 'cancelled' | 'expired';
		isComp?: boolean;
		origin?: 'online' | 'staff' | 'walk_in';
		currency?: string;
		balanceAmount?: number;
		balanceSettledAt?: Date;
		/** By default the whole Balance of a settled one. */
		balanceSettledAmount?: number;
	}
) {
	seq += 1;
	const [row] = await testDb.insert(reservations).values({
		eventSessionId: sessionId,
		guestEmail: values.origin === 'walk_in' ? null : `guest${seq}@example.com`,
		guestName: values.guestName,
		quantity: values.quantity ?? 2,
		totalAmount: values.balanceAmount ?? 0,
		depositAmount: 0,
		balanceAmount: values.balanceAmount ?? 0,
		currency: values.currency ?? 'EUR',
		balanceSettledAt: values.balanceSettledAt ?? null,
		balanceSettledAmount: values.balanceSettledAmount ?? (values.balanceSettledAt ? values.balanceAmount : 0),
		status: values.status ?? 'confirmed',
		isComp: values.isComp ?? false,
		origin: values.origin ?? 'online',
		accessToken: `atk-attendance-${Date.now()}-${seq}`,
		expiresAt: new Date(Date.now() + 15 * 60 * 1000),
	}).returning();
	return row;
}

async function seedCheckIn(reservationId: string, guests: number, undone = false) {
	await testDb.insert(checkIns).values({
		reservationId,
		guests,
		method: 'manual',
		undoneAt: undone ? new Date() : null,
	});
}

describe('attendance', () => {
	beforeEach(async () => {
		await setupTestDatabase();
	});

	it('counts partial arrivals, undone Check-ins, Walk-ins, Comps and totals across Seatings', async () => {
		const { event, lunch, dinner } = await seedEventWithTwoSeatings();

		// Lunch: party of 4 with 3 in — 3 arrived, 1 No-show.
		const four = await seedReservation(lunch.id, { guestName: 'Party of four', quantity: 4 });
		await seedCheckIn(four.id, 2);
		await seedCheckIn(four.id, 1);

		// An undone Check-in never counts.
		const undone = await seedReservation(lunch.id, { guestName: 'Undone', quantity: 2 });
		await seedCheckIn(undone.id, 2, true);

		// A Walk-in and a Comp count in their own columns, not as No-shows.
		await seedReservation(lunch.id, { guestName: 'Walk-in', quantity: 3, origin: 'walk_in' });
		await seedCheckIn((await seedReservation(lunch.id, { guestName: 'Comp', quantity: 2, isComp: true })).id, 2);

		// A cancelled Reservation is ignored everywhere.
		const cancelled = await seedReservation(lunch.id, { guestName: 'Cancelled', quantity: 5, status: 'cancelled' });
		await seedCheckIn(cancelled.id, 5);

		// Dinner: a plain confirmed party of 2, none in.
		await seedReservation(dinner.id, { guestName: 'No-shows', quantity: 2 });

		const { getEventAttendance } = await import('../../src/lib/server/services/attendance');
		const attendance = await getEventAttendance(event.id);

		expect(attendance.days).toHaveLength(1);
		const day = attendance.days[0];
		expect(day.date).toBe('2099-06-10');
		// One lunch and one dinner Service (each with one Seating), lunch first.
		expect(day.services.map((s) => s.kind)).toEqual(['lunch', 'dinner']);

		const lunchSeating = day.services[0].seatings[0];
		expect(lunchSeating.booked).toBe(6); // party of four + the undone party
		expect(lunchSeating.arrived).toBe(5); // 3 of the party of four + the Comp's 2
		expect(lunchSeating.noShows).toBe(3); // 1 from the party of four, 2 undone
		expect(lunchSeating.walkIns).toEqual({ parties: 1, guests: 3 });
		expect(lunchSeating.comps).toEqual({ parties: 1, guests: 2 });

		const dinnerSeating = day.services[1].seatings[0];
		expect(dinnerSeating.booked).toBe(2);
		expect(dinnerSeating.arrived).toBe(0);
		expect(dinnerSeating.noShows).toBe(2);
		expect(dinnerSeating.walkIns).toEqual({ parties: 0, guests: 0 });
		expect(dinnerSeating.comps).toEqual({ parties: 0, guests: 0 });

		expect(attendance.totals).toEqual({
			booked: 8,
			arrived: 5,
			noShows: 5,
			walkIns: { parties: 1, guests: 3 },
			comps: { parties: 1, guests: 2 },
		});
	});

	let paySeq = 0;
	async function seedPayment(
		reservationId: string,
		values: { amount: number; currency?: string; status?: 'succeeded' | 'partially_refunded' | 'refunded'; refundedAmount?: number }
	) {
		paySeq += 1;
		await testDb.insert(payments).values({
			reservationId,
			stripePaymentIntentId: `pi-attendance-${Date.now()}-${paySeq}`,
			amount: values.amount,
			currency: values.currency ?? 'EUR',
			status: values.status ?? 'succeeded',
			refundedAmount: values.refundedAmount ?? 0,
			idempotencyKey: `idk-attendance-${Date.now()}-${paySeq}`,
		});
	}

	it('getEventMoney (issue 057): deposits kept, refunds, settled Balances, per currency', async () => {
		const { event, lunch } = await seedEventWithTwoSeatings();
		const { getEventMoney } = await import('../../src/lib/server/services/event-money');

		// A fully paid Deposit, kept entirely.
		const kept = await seedReservation(lunch.id, { guestName: 'Kept' });
		await seedPayment(kept.id, { amount: 5000 });

		// A partially refunded Deposit: 5000 - 2000 kept, 2000 refunded.
		const partial = await seedReservation(lunch.id, { guestName: 'Partial' });
		await seedPayment(partial.id, { amount: 5000, status: 'partially_refunded', refundedAmount: 2000 });

		// A fully refunded Deposit: kept 0, refunded 3000.
		const refunded = await seedReservation(lunch.id, { guestName: 'Refunded' });
		await seedPayment(refunded.id, { amount: 3000, status: 'refunded', refundedAmount: 3000 });

		// A pending Payment never counts.
		const pending = await seedReservation(lunch.id, { guestName: 'Pending pay' });
		await seedPayment(pending.id, { amount: 9000, status: 'succeeded' });
		await testDb.update(payments).set({ status: 'pending' }).where(
			(await import('drizzle-orm')).eq(payments.reservationId, pending.id)
		);

		// Balances: settled ones count, unsettled don't.
		await seedReservation(lunch.id, { guestName: 'Settled', balanceAmount: 4000, balanceSettledAt: new Date() });
		await seedReservation(lunch.id, { guestName: 'Unsettled', balanceAmount: 7000 });

		// Grown after paying: a difference is owed again, what was paid counts.
		await seedReservation(lunch.id, { guestName: 'Grown', balanceAmount: 9000, balanceSettledAmount: 6000 });

		// Settled at the door: 15.00 with a gift card, credited back 5.00 since,
		// and 20.00 on the terminal.
		const mixed = await seedReservation(lunch.id, { guestName: 'Mixed', balanceAmount: 3000, balanceSettledAt: new Date(), balanceSettledAmount: 2000 });
		const [card] = await testDb
			.insert(giftCards)
			.values({ code: 'GERM-MONE-YYYY', initialAmount: 5000, balance: 4000, expiresAt: new Date('2199-01-01') })
			.returning();
		await testDb.insert(giftCardLedger).values([
			{ giftCardId: card.id, amount: -1500, reason: 'door', reservationId: mixed.id },
			{ giftCardId: card.id, amount: 500, reason: 'door', reservationId: mixed.id },
		]);

		// A cancelled Reservation's settled Balance is ignored.
		await seedReservation(lunch.id, { guestName: 'Cancelled settled', status: 'cancelled', balanceAmount: 6000, balanceSettledAt: new Date() });

		// Another Event's money stays out.
		const other = await seedEventWithTwoSeatings();
		const otherReservation = await seedReservation(other.lunch.id, { guestName: 'Other event' });
		await seedPayment(otherReservation.id, { amount: 1000 });

		const eur = (await getEventMoney(event.id)).find((m) => m.currency === 'EUR');
		expect(eur).toBeDefined();
		expect(eur!.depositsKept).toBe(8000); // 5000 + 3000 + 0
		expect(eur!.refunds).toBe(5000); // 2000 + 3000
		expect(eur!.balancesCollected).toBe(13000); // 4000 + 6000 + 1000 + 2000
	});

	it('getEventMoney splits two currencies and returns none for an Event without money', async () => {
		const { event, lunch } = await seedEventWithTwoSeatings();
		const { getEventMoney } = await import('../../src/lib/server/services/event-money');

		const eur = await seedReservation(lunch.id, { guestName: 'EUR' });
		await seedPayment(eur.id, { amount: 2500 });
		const usd = await seedReservation(lunch.id, { guestName: 'USD', currency: 'USD' });
		await seedPayment(usd.id, { amount: 4000, currency: 'USD', status: 'partially_refunded', refundedAmount: 1000 });
		await seedReservation(lunch.id, { guestName: 'USD settled', currency: 'USD', balanceAmount: 8000, balanceSettledAt: new Date() });

		const money = await getEventMoney(event.id);
		expect(money.map((m) => m.currency)).toEqual(['EUR', 'USD']);
		expect(money[0]).toEqual({ currency: 'EUR', depositsKept: 2500, refunds: 0, balancesCollected: 0 });
		expect(money[1]).toEqual({ currency: 'USD', depositsKept: 3000, refunds: 1000, balancesCollected: 8000 });

		const other = await seedEventWithTwoSeatings();
		expect(await getEventMoney(other.event.id)).toEqual([]);
	});

	it('isEventOver flips at the last Seating end time, and never without Seatings', async () => {
		const { isEventOver } = await import('../../src/lib/server/services/attendance');
		const end = new Date('2099-06-10T21:00:00Z');
		expect(isEventOver(end, new Date('2099-06-10T20:59:59Z'))).toBe(false);
		expect(isEventOver(end, new Date('2099-06-10T21:00:00Z'))).toBe(true);
		expect(isEventOver(end, new Date('2099-06-11T00:00:00Z'))).toBe(true);
		expect(isEventOver(null, new Date())).toBe(false);
	});
});

describe('getDayAttendance (issue 056)', () => {
	beforeEach(async () => {
		await setupTestDatabase();
	});

	it('shows live counts, No-shows only for ended Seatings, seats left', async () => {
		const { event, lunch, dinner } = await seedEventWithTwoSeatings();
		// Now: after lunch (12h–13h15) has ended, before dinner (19h).
		const now = new Date('2099-06-10T15:00:00Z');

		// Lunch: a party of 4 with 3 in — 3 arrived, 1 No-show (ended).
		const four = await seedReservation(lunch.id, { guestName: 'Party of four', quantity: 4 });
		await seedCheckIn(four.id, 3);
		// An undone Check-in never counts: 2 still to come in the ended lunch.
		const undone = await seedReservation(lunch.id, { guestName: 'Undone', quantity: 2 });
		await seedCheckIn(undone.id, 2, true);
		// A Walk-in and a Comp hold a place too, and are told apart.
		await seedReservation(lunch.id, { guestName: 'Walk-in', quantity: 3, origin: 'walk_in' });
		await seedReservation(lunch.id, { guestName: 'Comp', quantity: 2, isComp: true });

		// Dinner (not ended): no No-shows yet, a party of 2 fully in.
		const two = await seedReservation(dinner.id, { guestName: 'Two', quantity: 2 });
		await seedCheckIn(two.id, 2);

		const { getDayAttendance } = await import('../../src/lib/server/services/attendance');
		const day = await getDayAttendance(event.id, '2099-06-10', now);

		expect(day.date).toBe('2099-06-10');
		expect(day.services.map((s) => s.kind)).toEqual(['lunch', 'dinner']);

		const lunchSeating = day.services[0].seatings[0];
		expect(lunchSeating.ended).toBe(true);
		expect(lunchSeating.booked).toBe(11); // 4 + 2 + the Walk-in's 3 + the Comp's 2
		expect(lunchSeating.arrived).toBe(3);
		// Ended: who hasn't come is a No-show, no longer still to come.
		expect(lunchSeating.stillToCome).toBe(0);
		expect(lunchSeating.noShows).toBe(8); // 1 + 2 undone + 3 + 2
		expect(lunchSeating.walkIns).toEqual({ parties: 1, guests: 3 });
		expect(lunchSeating.comps).toEqual({ parties: 1, guests: 2 });
		expect(lunchSeating.seatsLeft).toBe(29); // 40 − 11

		const dinnerSeating = day.services[1].seatings[0];
		expect(dinnerSeating.ended).toBe(false);
		expect(dinnerSeating.noShows).toBe(0);
		expect(dinnerSeating.stillToCome).toBe(0);
		expect(dinnerSeating.seatsLeft).toBe(38);

		expect(day.totals).toEqual({
			booked: 13,
			arrived: 5,
			stillToCome: 0,
			noShows: 8,
			walkIns: { parties: 1, guests: 3 },
			comps: { parties: 1, guests: 2 }
		});
		expect(day.services[0].totals.noShows).toBe(8);
		expect(day.services[1].totals.noShows).toBe(0);
	});

	it('gives null seats left without capacity, and none before the Seating has ended', async () => {
		const [event] = await testDb
			.insert(events)
			.values({
				titleEn: 'No capacity',
				titleFr: 'Sans capacité',
				descriptionEn: 'd',
				descriptionFr: 'd',
				startDate: new Date('2099-07-01'),
				endDate: new Date('2099-07-01'),
				locationEn: 'Paris',
				locationFr: 'Paris',
				visibility: 'public',
				depositType: 'fixed',
				depositValue: 2000,
			})
			.returning();
		const startTime = new Date('2099-07-01T12:00:00Z');
		const endTime = new Date('2099-07-01T13:00:00Z');
		const [seating] = await testDb
			.insert(eventSessions)
			.values({
				eventId: event.id,
				serviceId: await seedServiceForSession(testDb, event.id, startTime, endTime, { priceAmount: 6500 }),
				startTime,
				endTime,
				totalCapacity: null,
				availableCapacity: null,
				published: true,
			})
			.returning();
		await seedReservation(seating.id, { guestName: 'Nobody in', quantity: 5 });
		// A Walk-in coming in never lowers the guests of the others still to come.
		const walkIn = await seedReservation(seating.id, { guestName: 'Walk-in', quantity: 3, origin: 'walk_in' });
		await seedCheckIn(walkIn.id, 3);

		const { getDayAttendance } = await import('../../src/lib/server/services/attendance');
		// Before the end: no No-shows yet.
		const before = await getDayAttendance(event.id, '2099-07-01', new Date('2099-07-01T12:30:00Z'));
		expect(before.services[0].seatings[0]).toMatchObject({
			booked: 8,
			arrived: 3,
			stillToCome: 5,
			noShows: 0,
			ended: false,
			totalCapacity: null,
			seatsLeft: null
		});
		// After the end: the absent guests become No-shows.
		const after = await getDayAttendance(event.id, '2099-07-01', new Date('2099-07-01T13:00:00Z'));
		expect(after.services[0].seatings[0].noShows).toBe(5);
		expect(after.services[0].seatings[0].ended).toBe(true);
	});

	it('counts whoever holds a place: booked is those arrived plus those still to come', async () => {
		const { event, dinner } = await seedEventWithTwoSeatings();
		await testDb.update(eventSessions).set({ totalCapacity: 10, availableCapacity: 10 }).where(eq(eventSessions.id, dinner.id));
		const online = await seedReservation(dinner.id, { guestName: 'Online', quantity: 4 });
		await seedCheckIn(online.id, 3);
		const walkIn = await seedReservation(dinner.id, { guestName: 'Walk-in', quantity: 2, origin: 'walk_in' });
		await seedCheckIn(walkIn.id, 2);
		// A Walk-in whose arrival was undone is expected again.
		const undone = await seedReservation(dinner.id, { guestName: 'Undone', quantity: 1, origin: 'walk_in' });
		await seedCheckIn(undone.id, 1, true);
		// An invitation not arrived yet, and a cancelled party that holds nothing.
		await seedReservation(dinner.id, { guestName: 'Invited', quantity: 6, isComp: true, origin: 'staff' });
		await seedReservation(dinner.id, { guestName: 'Cancelled', quantity: 5, status: 'cancelled' });

		const { getDayAttendance } = await import('../../src/lib/server/services/attendance');
		const day = await getDayAttendance(event.id, '2099-06-10', new Date('2099-06-10T19:30:00Z'));

		const figures = {
			booked: 13,
			arrived: 5,
			stillToCome: 8,
			noShows: 0,
			walkIns: { parties: 2, guests: 3 },
			comps: { parties: 1, guests: 6 },
		};
		expect(day.totals).toEqual(figures);
		expect(day.services[1].totals).toEqual(figures);
		// Three people too many.
		expect(day.services[1].seatings[0].seatsLeft).toBe(-3);
	});
});

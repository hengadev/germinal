// @vitest-environment node
/**
 * Parties added on the spot: what the door is told once one is saved, and the removal of
 * one added by mistake, which then counts nowhere.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, checkIns, events, eventSessions, reservations, users } from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import { staffAccess } from '../../src/lib/staff/access';
import type { StaffPermission } from '../../src/lib/staff/permissions';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
}));
vi.mock('../../src/lib/server/services/stripe', () => ({ createCheckoutSession: vi.fn() }));

beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';
const today = dayOf(new Date(), ZONE);
const now = new Date(`${today}T18:30:00Z`);
/** The door's hours, in the winter or the summer of the day the tests run. */
const hour = (text: string) => text.replace(/\s/g, ' ');

const walkInService = () => import('../../src/lib/server/services/walk-ins');
const spot = () => import('../../src/lib/server/services/spot-parties');
const balance = () => import('../../src/lib/server/services/balance');

async function person(firstName: string) {
	const [user] = await testDb
		.insert(users)
		.values({ email: `${crypto.randomUUID()}@example.com`, firstName, lastName: 'Porte', passwordHash: 'x', role: 'staff' })
		.returning();
	return user.id;
}

async function seed(capacity: number | null = 24) {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${today}T18:00:00Z`),
			endDate: new Date(`${today}T21:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const start = new Date(`${today}T18:00:00Z`);
	const end = new Date(`${today}T20:00:00Z`);
	const serviceId = await seedServiceForSession(testDb, event.id, start, end, { priceAmount: 8500 });
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime: start, endTime: end, totalCapacity: capacity, availableCapacity: capacity })
		.returning();
	return { event, seating, actorId: await person('Ana') };
}
type Seeded = Awaited<ReturnType<typeof seed>>;

function access(permissions: StaffPermission[], at: Date = now) {
	return staffAccess({ kind: 'assignment', rolePermissions: permissions }, [today], ZONE, at);
}
const porte = () => access(['guest_list', 'walk_in', 'manual_check_in']);
const responsable = () => access(['guest_list', 'walk_in', 'correct_mistake', 'settle_balance']);

async function add(s: Seeded, quantity = 3, name = 'Ana Rivière') {
	const { createWalkIn } = await walkInService();
	const result = await createWalkIn({ access: porte(), eventId: s.event.id, seatingId: s.seating.id, name, quantity, actorId: s.actorId });
	if (!result.ok) throw new Error(result.error);
	return result.reservationId;
}
async function remove(s: Seeded, reservationId: string, by = { access: porte(), actorId: s.actorId }) {
	return (await spot()).removeSpotParty({ ...by, eventId: s.event.id, reservationId });
}
const free = async (s: Seeded) =>
	(await testDb.select().from(eventSessions).where(eq(eventSessions.id, s.seating.id)))[0].availableCapacity;
const parties = () => testDb.select().from(reservations);
const journal = () => testDb.select().from(auditLog).where(eq(auditLog.action, 'reservation.remove'));

describe('what the door is told of a saved party', () => {
	it('says who, how many, for which meal, and what to collect', async () => {
		const s = await seed();
		const id = await add(s);
		const saved = await (await spot()).spotPartySaved(id);
		const at = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', timeZone: ZONE })
			.format(s.seating.startTime)
			.replace(':', ' h ');
		expect(saved?.reservationId).toBe(id);
		expect(hour(saved!.message)).toBe(`Ana Rivière, 3 personnes : dîner de ${at}. 255,00 € à encaisser.`);
	});

	it('says that the Seating now holds more than it has places, with what others added', async () => {
		const s = await seed(4);
		await add(s, 2, 'Un Collègue');
		const saved = await (await spot()).spotPartySaved(await add(s, 3));
		expect(hour(saved!.message)).toMatch(/255,00 € à encaisser\. 5 personnes pour 4 places\.$/);
	});

	it('asks nothing for an invitation', async () => {
		const s = await seed(null);
		const { createCompOnTheSpot } = await import('../../src/lib/server/services/comps');
		const result = await createCompOnTheSpot({
			access: access(['guest_list', 'comp']),
			eventId: s.event.id,
			seatingId: s.seating.id,
			name: 'Invité Seul',
			quantity: 1,
			actorId: s.actorId,
		});
		const saved = await (await spot()).spotPartySaved((result as { reservationId: string }).reservationId);
		expect(hour(saved!.message)).toMatch(/^Invité Seul, 1 personne : dîner de \d+ h 00\.$/);
	});
});

describe('removing a party added by mistake', () => {
	it('deletes it, gives the places back, and leaves a line in the Journal', async () => {
		const s = await seed(24);
		const id = await add(s);
		expect(await free(s)).toBe(21);

		expect(await remove(s, id)).toEqual({ ok: true, guestName: 'Ana Rivière', message: 'Retiré : les 3 places sont libérées.' });
		expect(await free(s)).toBe(24);
		expect(await parties()).toEqual([]);
		expect(await testDb.select().from(checkIns)).toEqual([]);
		expect(await journal()).toMatchObject([
			{ adminId: s.actorId, entityId: id, metadata: { quantity: 3, origin: 'walk_in' } },
		]);
		expect(JSON.stringify(await journal())).not.toContain('Rivière');
	});

	it('counts nowhere afterwards: not as a Walk-in, a No-show or a cancellation, nor in the export', async () => {
		const s = await seed(24);
		await remove(s, await add(s));

		const { getEventAttendance, getDayAttendance } = await import('../../src/lib/server/services/attendance');
		const none = { parties: 0, guests: 0 };
		const over = { booked: 0, arrived: 0, noShows: 0, walkIns: none, comps: none };
		expect((await getEventAttendance(s.event.id)).totals).toEqual(over);
		expect((await getDayAttendance(s.event.id, today, new Date(`${today}T23:00:00Z`))).totals).toMatchObject(over);
		const { exportReservationsToCSV } = await import('../../src/lib/server/services/export');
		expect(await exportReservationsToCSV()).not.toContain('Ana Rivière');
	});

	it('hands out no seat that is still taken on an overfull Seating', async () => {
		const s = await seed(4);
		await add(s, 4, 'Déjà Là');
		await remove(s, await add(s, 3));
		expect(await free(s)).toBe(0);
	});

	it('removes it once when two ask at the same moment, and answers both', async () => {
		const s = await seed(24);
		const id = await add(s);
		const answers = await Promise.all([remove(s, id), remove(s, id)]);

		expect(answers.map((answer) => answer.ok)).toEqual([true, true]);
		expect(answers.filter((answer) => answer.ok && answer.alreadyRemoved)).toEqual([
			{ ok: true, message: 'Ce groupe avait déjà été retiré.', alreadyRemoved: true },
		]);
		expect(await free(s)).toBe(24);
		expect(await journal()).toHaveLength(1);
	});

	it('is for whoever added it, and whoever corrects mistakes', async () => {
		const s = await seed();
		const id = await add(s);
		const colleague = await person('Jean');

		expect(await remove(s, id, { access: porte(), actorId: colleague })).toEqual({
			ok: false,
			error: 'Vous n’avez pas la permission de retirer ce groupe.',
		});
		expect(await parties()).toHaveLength(1);
		expect(await remove(s, id, { access: responsable(), actorId: colleague })).toMatchObject({ ok: true });
	});

	it('is told on the list to those who may, and to them only', async () => {
		const s = await seed();
		await add(s);
		const colleague = await person('Jean');
		const { getDayGuestList } = await import('../../src/lib/server/services/day-guest-list');
		const { withRemovable } = await spot();
		const seen = async (who: ReturnType<typeof porte>, viewerId: string) => {
			const list = await getDayGuestList(who, s.event.id);
			await withRemovable(who, list!, viewerId);
			return list!.seatings[0].parties[0].removable ?? false;
		};
		expect(await seen(porte(), s.actorId)).toBe(true);
		expect(await seen(porte(), colleague)).toBe(false);
		expect(await seen(responsable(), colleague)).toBe(true);
	});

	it('ends with the Day, for whoever added it too', async () => {
		const s = await seed();
		const id = await add(s);
		const later = new Date(now.getTime() + 48 * 3600 * 1000);

		expect(await remove(s, id, { access: access(['guest_list', 'walk_in'], later), actorId: s.actorId })).toMatchObject({ ok: false });
		// A Day of its own under way, which is not the party's.
		const tomorrow = dayOf(later, ZONE);
		const otherDay = staffAccess({ kind: 'admin' }, [today, tomorrow], ZONE, new Date(`${tomorrow}T12:00:00Z`));
		expect(await remove(s, id, { access: otherDay, actorId: s.actorId })).toEqual({
			ok: false,
			error: "Cette réservation n'est pas pour le jour en cours.",
		});
		expect(await parties()).toHaveLength(1);
	});

	it('takes an invitation made on the spot, never one made ahead', async () => {
		const s = await seed();
		const { createCompOnTheSpot } = await import('../../src/lib/server/services/comps');
		const who = access(['guest_list', 'comp']);
		const made = await createCompOnTheSpot({ access: who, eventId: s.event.id, seatingId: s.seating.id, name: 'Sur Place', quantity: 2, actorId: s.actorId });
		const id = (made as { reservationId: string }).reservationId;
		expect(await remove(s, id, { access: who, actorId: s.actorId })).toMatchObject({ ok: true });
		expect(await free(s)).toBe(24);

		const ahead = await add(s, 2, 'Invité En Avance');
		await testDb.update(reservations).set({ origin: 'online', isComp: true, balanceAmount: 0, totalAmount: 0, madeBy: null }).where(eq(reservations.id, ahead));
		expect(await remove(s, ahead, { access: responsable(), actorId: s.actorId })).toEqual({ ok: false, error: 'Ce groupe ne peut pas être retiré.' });
	});

	it('takes the whole party only', async () => {
		const s = await seed();
		const id = await add(s);
		await testDb.update(checkIns).set({ guests: 2 });
		expect(await remove(s, id)).toEqual({ ok: false, error: 'Tout le groupe n’est pas entré : il ne peut pas être retiré.' });
		expect(await parties()).toHaveLength(1);
	});
});

describe('a party that has paid something', () => {
	const refused = { ok: false, error: 'Annulez d’abord le règlement.' };
	const settling = async (s: Seeded, reservationId: string) =>
		({ access: responsable(), eventId: s.event.id, reservationId, actorId: s.actorId });

	it('is refused while its Balance is settled, and removed once that is undone', async () => {
		const s = await seed();
		const id = await add(s);
		const { settleBalance, undoSettleBalance } = await balance();
		await settleBalance(await settling(s, id));

		expect(await remove(s, id)).toEqual(refused);
		expect(await free(s)).toBe(21);
		expect(await journal()).toEqual([]);

		await undoSettleBalance(await settling(s, id));
		expect(await remove(s, id)).toMatchObject({ ok: true });
	});

	it('is refused for a part paid by gift card, which is not touched', async () => {
		const s = await seed();
		const id = await add(s);
		const { issueGiftCard, getGiftCard } = await import('../../src/lib/server/services/gift-cards');
		const card = await issueGiftCard({ amount: 1000, origin: 'admin' });
		const { settleBalanceWithGiftCard } = await balance();
		await settleBalanceWithGiftCard({ ...(await settling(s, id)), code: card.code });

		expect(await remove(s, id)).toEqual(refused);
		expect((await getGiftCard(card.id))!.card.balance).toBe(0);
		expect((await getGiftCard(card.id))!.ledger.map((line) => line.reservationId)).toContain(id);
		expect(await parties()).toHaveLength(1);
	});

	it('never loses money collected while it is being removed', async () => {
		const s = await seed();
		const id = await add(s);
		const { settleBalance } = await balance();
		const [settled, removed] = await Promise.all([settleBalance(await settling(s, id)), remove(s, id)]);

		expect([settled.ok, removed.ok].filter(Boolean)).toHaveLength(1);
		expect(await parties()).toHaveLength(settled.ok ? 1 : 0);
	});
});

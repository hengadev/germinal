// @vitest-environment node
/**
 * The minute after « Marquer réglé »: whoever has just settled a Balance may
 * undo it, without the permission to correct a mistake, and takes back that
 * payment alone. The server's clock decides.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	auditLog,
	eventDays,
	eventServices,
	eventSessions,
	events,
	giftCardLedger,
	reservations,
	users,
} from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import { staffAccess } from '../../src/lib/staff/access';
import { STARTING_STAFF_ROLES, type StaffPermission } from '../../src/lib/staff/permissions';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
}));
vi.mock('../../src/lib/server/services/email', () => ({
	sendReservationModifiedEmail: vi.fn().mockResolvedValue(true),
}));

beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';
const svc = () => import('../../src/lib/server/services/balance');
const giftCards = () => import('../../src/lib/server/services/gift-cards');
const permissionsOf = (role: string) => STARTING_STAFF_ROLES.find((r) => r.name === role)!.permissions;

async function person(firstName: string) {
	const [user] = await testDb
		.insert(users)
		.values({ email: `${firstName}-${crypto.randomUUID()}@example.com`, firstName, lastName: 'Lindqvist', passwordHash: 'x', role: 'staff' })
		.returning();
	return user;
}

/** Greta Olsen, 130,00 € due on site, and Nora of the Salle, who settles. */
async function seed() {
	const now = new Date();
	const today = dayOf(now, ZONE);
	const nora = await person('Nora');
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: now, endDate: new Date(now.getTime() + 3600_000), visibility: 'public', timeZone: ZONE })
		.returning();
	const [day] = await testDb.insert(eventDays).values({ eventId: event.id, date: today }).returning();
	const [service] = await testDb
		.insert(eventServices)
		.values({ dayId: day.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId: service.id, startTime: now, endTime: new Date(now.getTime() + 7200_000), totalCapacity: 20, availableCapacity: 18 })
		.returning();
	const [party] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id,
			guestEmail: 'greta@example.com',
			guestName: 'Greta Olsen',
			quantity: 2,
			totalAmount: 13000,
			depositAmount: 0,
			balanceAmount: 13000,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(now.getTime() + 3600_000),
		})
		.returning();

	const accessOf = (rolePermissions: StaffPermission[]) => staffAccess({ kind: 'assignment', rolePermissions }, [today], ZONE, now);
	const salle = accessOf(permissionsOf('Salle'));
	const input = { access: salle, eventId: event.id, reservationId: party.id, actorId: nora.id };
	const read = async () => (await testDb.select().from(reservations).where(eq(reservations.id, party.id)))[0];
	/** Undoes it that many seconds after it was settled. */
	const undoAfter = async (seconds: number, who: object = {}) => {
		const at = (await read()).balanceSettledAt!.getTime();
		return (await svc()).undoSettleBalance({ ...input, now: new Date(at + seconds * 1000), ...who });
	};
	const listed = async (actorId = nora.id) => {
		const { getDayGuestList } = await import('../../src/lib/server/services/day-guest-list');
		const list = (await getDayGuestList(salle, event.id))!;
		await (await svc()).withOwnUndo(salle, list, actorId);
		return list.seatings[0].parties[0];
	};
	const journal = async () => (await testDb.select().from(auditLog).orderBy(auditLog.createdAt)).map((line) => [line.action, line.adminId]);
	return { event, party, nora, input, accessOf, read, undoAfter, listed, journal };
}

describe('undoing what one has just settled', () => {
	it('works at 59 seconds, and the Journal keeps both', async () => {
		const s = await seed();
		expect(await (await svc()).settleBalance(s.input)).toEqual({ ok: true });
		expect(await s.undoAfter(59)).toEqual({ ok: true });
		expect(await s.read()).toMatchObject({ balanceSettledAt: null, balanceSettledBy: null, balanceSettledAmount: 0 });
		expect(await s.journal()).toEqual([
			['reservation.balance_settled', s.nora.id],
			['reservation.balance_settled_undo', s.nora.id],
		]);
	});

	it('is refused at 61 seconds, except to whoever corrects mistakes', async () => {
		const s = await seed();
		await (await svc()).settleBalance(s.input);
		expect(await s.undoAfter(61)).toEqual({ ok: false, error: expect.stringContaining('Plus d’une minute') });
		expect((await s.read()).balanceSettledAmount).toBe(13000);
		expect(await s.undoAfter(61, { access: s.accessOf(permissionsOf('Responsable')) })).toEqual({ ok: true });
	});

	it('is refused to someone else, with the same role and in the same minute', async () => {
		const s = await seed();
		await (await svc()).settleBalance(s.input);
		const other = await person('Ines');
		expect(await s.undoAfter(1, { actorId: other.id })).toEqual({ ok: false, error: expect.stringContaining('permission') });
		expect((await s.read()).balanceSettledAt).not.toBeNull();
	});

	it('is told to that person alone, with what is left of the minute', async () => {
		const s = await seed();
		expect((await s.listed()).ownUndoLeft).toBeUndefined();
		await (await svc()).settleBalance(s.input);
		const left = (await s.listed()).ownUndoLeft!;
		expect(left).toBeGreaterThan(50_000);
		expect(left).toBeLessThanOrEqual(60_000);
		expect((await s.listed((await person('Ines')).id)).ownUndoLeft).toBeUndefined();

		await testDb.update(reservations).set({ balanceSettledAt: new Date(Date.now() - 61_000) }).where(eq(reservations.id, s.party.id));
		expect((await s.listed()).ownUndoLeft).toBe(0);
	});

	it('credits a gift card back once, even when pressed twice at once', async () => {
		const s = await seed();
		const card = await (await giftCards()).issueGiftCard({ amount: 20000, origin: 'admin' });
		expect(await (await svc()).settleBalanceWithGiftCard({ ...s.input, code: card.code })).toMatchObject({ settled: true });
		const results = await Promise.all([s.undoAfter(10), s.undoAfter(10)]);
		expect(results.filter((result) => result.ok)).toHaveLength(1);
		expect((await (await giftCards()).getGiftCard(card.id))!.card.balance).toBe(20000);
		expect((await testDb.select().from(giftCardLedger)).filter((line) => line.reason === 'door' && line.amount > 0)).toHaveLength(1);
	});

	it('takes back that payment alone: the gift card that had paid a part keeps it', async () => {
		const s = await seed();
		const [first, second] = [
			await (await giftCards()).issueGiftCard({ amount: 3500, origin: 'admin' }),
			await (await giftCards()).issueGiftCard({ amount: 20000, origin: 'admin' }),
		];
		const left = async () =>
			Promise.all([first, second].map(async ({ id }) => (await (await giftCards()).getGiftCard(id))!.card.balance));
		const pay = async (code: string) => (await svc()).settleBalanceWithGiftCard({ ...s.input, code });

		await pay(first.code);
		await pay(second.code);
		expect(await left()).toEqual([0, 10500]);
		expect(await s.undoAfter(5)).toEqual({ ok: true });
		expect(await left()).toEqual([0, 20000]);

		// The same with the terminal: no card moves.
		await (await svc()).settleBalance(s.input);
		expect(await s.undoAfter(5)).toEqual({ ok: true });
		expect(await left()).toEqual([0, 20000]);
		expect(await s.read()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 0 });
	});

	it('is not offered once a change of the party covered the Balance with what others collected', async () => {
		const s = await seed();
		const { changeGuests } = await import('../../src/lib/server/services/party-size');
		const change = (quantity: number) => changeGuests({ reservationId: s.party.id, quantity, actorId: s.nora.id });
		const other = await person('Ines');
		await (await svc()).settleBalance({ ...s.input, actorId: other.id });
		await change(3);
		expect(await change(2)).toMatchObject({ ok: true });
		// Settled again, by whoever changed the party: not their payment.
		expect(await s.read()).toMatchObject({ balanceSettledBy: s.nora.id, balanceSettledAmount: 13000 });
		expect((await s.listed()).ownUndoLeft).toBeUndefined();
		expect(await s.undoAfter(1)).toEqual({ ok: false, error: expect.stringContaining('permission') });
	});
});

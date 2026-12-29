// @vitest-environment node
/**
 * The admin list of Events: how full each one is, and its deletion, refused as soon as it has
 * a Reservation.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { coupons, eventMenus, events, eventSessions, media, reservations, tasks, users } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, seedServiceForSession, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();
const deleteFromS3 = vi.fn(async (_key: string) => {});

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

vi.mock('../../src/lib/server/services/s3', () => ({ deleteFromS3 }));

afterAll(async () => {
	await closeTestDatabase();
});

let admin: string;
beforeEach(async () => {
	await setupTestDatabase();
	deleteFromS3.mockClear();
	const [user] = await testDb.insert(users).values({ email: `a${Date.now()}@example.com`, firstName: 'Ada', lastName: 'Admin', passwordHash: 'x', role: 'admin' }).returning();
	admin = user.id;
});

const page = () => import('../../src/routes/(admin)/admin/events/+page.server');
const locals = () => ({ user: { id: admin, role: 'admin' } });
const load = async () =>
	(await (await page()).load({ url: new URL('http://localhost/admin/events'), locals: locals() } as never)) as any;
async function remove(id: string) {
	const body = new FormData();
	body.set('id', id);
	return (await page()).actions.deleteEvent!({
		request: new Request('http://localhost/admin/events', { method: 'POST', body }),
		locals: locals(),
	} as never) as any;
}

async function seed(titleFr: string, capacity: number | null = 40) {
	const [event] = await testDb.insert(events).values({
		titleFr, visibility: 'public', startDate: new Date('2099-02-10T23:00:00Z'), endDate: new Date('2099-02-11T22:59:59Z'),
	}).returning();
	const [start, end] = [new Date('2099-02-11T18:00:00Z'), new Date('2099-02-11T22:00:00Z')];
	const serviceId = await seedServiceForSession(testDb, event.id, start, end);
	const [seating] = await testDb.insert(eventSessions).values({
		eventId: event.id, serviceId, startTime: start, endTime: end, published: true,
		totalCapacity: capacity, availableCapacity: capacity,
	}).returning();
	return { id: event.id, seatingId: seating.id };
}

const book = (seatingId: string, quantity: number, status: 'confirmed' | 'cancelled' = 'confirmed', isComp = false) =>
	testDb.insert(reservations).values({
		eventSessionId: seatingId, guestEmail: 'g@example.com', guestName: 'Jeanne Martin', quantity, status, isComp, accessToken: crypto.randomUUID(), expiresAt: new Date('2099-03-01'), depositAmount: 0, balanceAmount: 0,
		totalAmount: 0, currency: 'EUR',
	} as never);

describe('how full each Event is', () => {
	it('counts places and Reservations for all the Events, each in one query', async () => {
		const first = await seed('Automne', 72);
		const second = await seed('Printemps', null);
		const empty = await seed('Été');
		await book(first.seatingId, 29);
		await book(first.seatingId, 2, 'confirmed', true);
		await book(first.seatingId, 6, 'cancelled');
		await book(second.seatingId, 3);

		const select = vi.spyOn(testDb, 'select');
		const data = await load();
		const asked = select.mock.calls.length;
		await seed('Hiver');
		select.mockClear();
		await load();
		expect(select.mock.calls.length).toBe(asked);
		select.mockRestore();

		expect(data.standings[first.id].places).toBe('31 / 72 places');
		expect(data.standings[second.id].places).toBe('3 personnes');
		expect(data.standings[empty.id].places).toBe('0 / 40 places');
		// A cancelled Reservation holds no place, but is one.
		expect(data.reservationCounts).toEqual({ [first.id]: 3, [second.id]: 1 });
	});
});

describe('deleting an Event', () => {
	it('is refused with any Reservation, whatever its state, and nothing leaves', async () => {
		const { id, seatingId } = await seed('Automne');
		await book(seatingId, 2, 'cancelled');
		await book(seatingId, 2, 'cancelled');
		await testDb.insert(media).values({ type: 'image', url: 'u', s3Key: 'events/a.jpg', mimeType: 'image/jpeg', size: 1, eventId: id });

		const answer = await remove(id);

		expect(answer.status).toBe(409);
		expect(answer.data.error).toBe(
			'Cet événement a 2 réservations et ne peut pas être supprimé. Passez-le en brouillon pour le retirer du site.'
		);
		expect(await testDb.select().from(events)).toHaveLength(1);
		expect(await testDb.select().from(media)).toHaveLength(1);
		expect(deleteFromS3).not.toHaveBeenCalled();
	});

	it('is refused for a booking that was on its way', async () => {
		const { id, seatingId } = await seed('Automne');
		let deletion!: ReturnType<typeof remove>;
		await testDb.transaction(async (tx) => {
			// As a booking does: the Seating locked, then the Reservation written.
			await tx.select().from(eventSessions).where(eq(eventSessions.id, seatingId)).for('update');
			deletion = remove(id);
			await new Promise((resolve) => setTimeout(resolve, 200));
			await tx.insert(reservations).values({
				eventSessionId: seatingId, guestEmail: 'g@example.com', guestName: 'Jeanne', quantity: 1, status: 'confirmed', accessToken: crypto.randomUUID(), expiresAt: new Date('2099-03-01'), depositAmount: 0, balanceAmount: 0,
				totalAmount: 0, currency: 'EUR',
			} as never);
		});
		expect((await deletion).data.error).toContain('a 1 réservation et');
		expect(await testDb.select().from(events)).toHaveLength(1);
	});

	it('takes its menus, photos, tasks, codes and files with it', async () => {
		const { id } = await seed('Printemps');
		await testDb.insert(media).values({ type: 'image', url: 'u', s3Key: 'events/a.jpg', mimeType: 'image/jpeg', size: 1, eventId: id });
		await testDb.insert(eventMenus).values({ eventId: id, nameEn: 'Menu', nameFr: 'Menu' });
		await testDb.insert(tasks).values({ eventId: id, createdBy: admin, title: 'Fleurs' });
		await testDb.insert(coupons).values({ eventId: id, name: 'Amis', discountType: 'percent', discountValue: 10 } as never);
		// The storage failing does not bring the Event back.
		deleteFromS3.mockRejectedValueOnce(new Error('down'));

		expect(await remove(id)).toEqual({ success: 'Événement « Printemps » supprimé' });

		for (const table of [events, media, eventMenus, tasks, coupons, eventSessions]) {
			expect(await testDb.select().from(table), String(table[Symbol.for('drizzle:Name') as never])).toHaveLength(0);
		}
		expect(deleteFromS3).toHaveBeenCalledWith('events/a.jpg');
	});

	it('answers in French for an Event already gone', async () => {
		const answer = await remove(crypto.randomUUID());
		expect(answer).toMatchObject({ status: 404, data: { error: 'Cet événement n’existe plus.' } });
	});

	it('leaves the way to take a booked Event off the site', async () => {
		const { id, seatingId } = await seed('Automne');
		await book(seatingId, 2);
		const { actions } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
		const body = new FormData();
		body.set('visibility', 'draft');
		body.set('reservationsTold', '1');
		await actions.updatePublication!({
			request: new Request('http://localhost/x', { method: 'POST', body }), params: { id }, locals: locals(),
		} as never);
		const [event] = await testDb.select().from(events).where(eq(events.id, id));
		expect(event.visibility).toBe('draft');
	});
});

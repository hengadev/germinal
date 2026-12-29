// @vitest-environment node
/**
 * Taking an Event off the site keeps its Reservations and tells nobody: the Admin agrees to a
 * number of them, which the server counts again, confirmed and for Seatings to come only.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, reservations } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

async function seedEvent(values: Partial<typeof events.$inferInsert> = {}) {
	const [event] = await testDb
		.insert(events)
		.values({ titleFr: 'Table d’hiver', visibility: 'public', timeZone: 'Europe/Paris', ...values })
		.returning();
	return event.id;
}

async function book(eventId: string, start: string, statuses: ('confirmed' | 'cancelled' | 'pending')[]) {
	const startTime = new Date(start);
	const endTime = new Date(startTime.getTime() + 2 * 3_600_000);
	const serviceId = await seedServiceForSession(testDb, eventId, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId, serviceId, startTime, endTime, totalCapacity: 20, availableCapacity: 20 })
		.returning();
	for (const status of statuses) {
		await testDb.insert(reservations).values({
			eventSessionId: seating.id,
			guestEmail: 'ada@example.com',
			guestName: 'Ada',
			quantity: 2,
			totalAmount: 5000,
			currency: 'EUR',
			status,
			accessToken: crypto.randomUUID(),
			expiresAt: endTime,
			depositAmount: 5000,
			balanceAmount: 0,
		});
	}
}

async function takeOffline(id: string, reservationsTold: string) {
	const { actions } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
	const body = new FormData();
	for (const [name, value] of Object.entries({ visibility: 'draft', reservationsTold })) body.set(name, value);
	return (actions as any).updatePublication({
		request: new Request(`http://x/admin/events/${id}?/updatePublication`, { method: 'POST', body }),
		params: { id },
		locals: { user: { id: 'admin-1', role: 'admin' } },
	});
}

const visibilityOf = async (id: string) => (await testDb.select().from(events).where(eq(events.id, id)))[0].visibility;

describe('the Reservations counted before an Event is taken offline', () => {
	it('counts the confirmed ones, of the Seatings to come, of that Event', async () => {
		const id = await seedEvent();
		await book(id, '2020-01-10T18:00:00Z', ['confirmed']);
		await book(id, '2099-01-10T18:00:00Z', ['confirmed', 'confirmed', 'cancelled', 'pending']);
		await book(await seedEvent(), '2099-01-10T18:00:00Z', ['confirmed']);
		const { countConfirmedToCome } = await import('../../src/lib/server/services/event-sessions');
		expect(await countConfirmedToCome(id)).toBe(2);
	});

	it('saves nothing when that number is not the one the Admin was told, and says it', async () => {
		const id = await seedEvent();
		await book(id, '2099-01-10T18:00:00Z', ['confirmed', 'confirmed']);
		expect(await takeOffline(id, '0')).toMatchObject({ status: 409, data: { reservations: 2 } });
		expect(await visibilityOf(id)).toBe('public');

		expect(await takeOffline(id, '2')).toMatchObject({ success: 'Publication enregistrée.' });
		expect(await visibilityOf(id)).toBe('draft');
	});

	it('goes ahead when there is none left to keep', async () => {
		const id = await seedEvent();
		expect(await takeOffline(id, '3')).toMatchObject({ success: 'Publication enregistrée.' });
		expect(await visibilityOf(id)).toBe('draft');
	});
});

describe('the Spotlight that « À la une » would replace', () => {
	it('is named only when it is another Event', async () => {
		const { getOtherSpotlight } = await import('../../src/lib/server/services/events');
		const id = await seedEvent();
		expect(await getOtherSpotlight(id)).toBeNull();
		const other = await seedEvent({ titleFr: 'Braises', isSpotlight: true });
		expect(await getOtherSpotlight(id)).toMatchObject({ titleFr: 'Braises' });
		expect(await getOtherSpotlight(other)).toBeNull();
	});
});

// @vitest-environment node
/**
 * The payments and waitlist CSV exports run their relational query with
 * the row limit and status filter (they once chained .limit() onto
 * findMany(), which has no such method, so every export threw).
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { events, eventSessions, reservations, payments, waitlist } from '../../src/lib/server/db/schema';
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

async function seedSeating() {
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
		})
		.returning();
	const startTime = new Date('2099-06-10T19:00:00Z');
	const endTime = new Date('2099-06-10T21:00:00Z');
	const [session] = await testDb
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
	return session;
}

let seq = 0;
async function seedPayment(sessionId: string, status: 'succeeded' | 'refunded') {
	seq += 1;
	const [reservation] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: sessionId,
			guestEmail: `guest${seq}@example.com`,
			guestName: `Guest ${seq}`,
			quantity: 2,
			totalAmount: 13000,
			depositAmount: 13000,
			balanceAmount: 0,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: `atk-export-${Date.now()}-${seq}`,
			expiresAt: new Date(Date.now() + 15 * 60 * 1000),
		})
		.returning();
	const [payment] = await testDb
		.insert(payments)
		.values({
			reservationId: reservation.id,
			stripePaymentIntentId: `pi_export_${Date.now()}_${seq}`,
			idempotencyKey: `idem-export-${Date.now()}-${seq}`,
			amount: 13000,
			currency: 'EUR',
			status,
		})
		.returning();
	return payment;
}

async function seedWaitlistEntry(sessionId: string) {
	seq += 1;
	const [entry] = await testDb
		.insert(waitlist)
		.values({
			eventSessionId: sessionId,
			email: `wait${seq}@example.com`,
			name: `Waiting ${seq}`,
			expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
		})
		.returning();
	return entry;
}

/** The data rows of a CSV, without its header line. */
function dataRows(csv: string): string[] {
	return csv.split('\n').slice(1).filter((line) => line.trim() !== '');
}

describe('payments and waitlist CSV exports', () => {
	beforeEach(async () => {
		await setupTestDatabase();
	});

	it('exports payments, filtered by status and capped by the limit', async () => {
		const session = await seedSeating();
		const succeeded = await seedPayment(session.id, 'succeeded');
		const refunded = await seedPayment(session.id, 'refunded');

		const { exportPaymentsToCSV } = await import('../../src/lib/server/services/export');

		const all = await exportPaymentsToCSV();
		expect(dataRows(all)).toHaveLength(2);
		expect(all).toContain(succeeded.id);
		expect(all).toContain(refunded.id);

		const onlyRefunded = await exportPaymentsToCSV({ status: 'refunded' });
		expect(dataRows(onlyRefunded)).toHaveLength(1);
		expect(onlyRefunded).toContain(refunded.id);

		expect(dataRows(await exportPaymentsToCSV({ limit: 1 }))).toHaveLength(1);
	});

	it('exports the waitlist, capped by the limit', async () => {
		const session = await seedSeating();
		const first = await seedWaitlistEntry(session.id);
		const second = await seedWaitlistEntry(session.id);

		const { exportWaitlistToCSV } = await import('../../src/lib/server/services/export');

		const all = await exportWaitlistToCSV();
		expect(dataRows(all)).toHaveLength(2);
		expect(all).toContain(first.id);
		expect(all).toContain(second.id);

		expect(dataRows(await exportWaitlistToCSV({ limit: 1 }))).toHaveLength(1);
	});
});

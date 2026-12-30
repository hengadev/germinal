// @vitest-environment node
/**
 * A request on a Waitlist stops after 7 days, and the guest is told once: the hourly job queues
 * one email per entry that ran out in the last day, still waiting, and stamps it in the same
 * transaction. Seatings whose bookings closed get nothing.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { emailQueue, events, eventSessions, reservations, waitlist } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
		SMTP_FROM_EMAIL: 'noreply@example.com',
		SMTP_FROM_NAME: 'Germinal',
		CONTACT_EMAIL: 'contact@example.com',
	},
	isBrevoConfigured: () => true,
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({
	get db() {
		return testDb;
	},
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

import { joinWaitlist } from '../../src/lib/server/services/waitlist';
import { tellEndedWaitlistEntries } from '../../src/lib/server/services/waitlist-ended';

afterAll(closeTestDatabase);

beforeEach(async () => {
	await setupTestDatabase();
	await testDb.delete(emailQueue);
});

const NOW = new Date('2099-01-10T12:00:00Z');
const HOUR = 3600_000;

/** A Seating starting in the future of NOW, with a bookings window that closes `closes` hours before it. */
async function seat(startTime = new Date('2099-01-22T18:00:00Z'), closesHours: number | null = null) {
	const [event] = await testDb
		.insert(events)
		.values({
			titleFr: 'Table d’hiver',
			titleEn: 'Winter Table',
			descriptionFr: 'Test',
			descriptionEn: 'Test',
			startDate: new Date('2099-01-01'),
			endDate: new Date('2099-12-31'),
			locationFr: 'Salle',
			locationEn: 'Venue',
			visibility: 'public',
			bookingClosesHoursBefore: closesHours,
		})
		.returning();
	const endTime = new Date(startTime.getTime() + 3 * HOUR);
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [row] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime, endTime, totalCapacity: 12, availableCapacity: 0, published: true, allowWaitlist: true })
		.returning();
	return row;
}

/** An entry that ran out `agoHours` before NOW (negative: runs out later). */
async function ran(seatingId: string, name: string, agoHours: number, more: Partial<typeof waitlist.$inferInsert> = {}) {
	const [entry] = await testDb
		.insert(waitlist)
		.values({
			eventSessionId: seatingId,
			name,
			email: `${name.toLowerCase()}@example.com`,
			expiresAt: new Date(NOW.getTime() - agoHours * HOUR),
			...more,
		})
		.returning();
	return entry;
}

const queued = () => testDb.select().from(emailQueue);

describe('tell-ended-waitlists', () => {
	it('tells a guest once, even when the job runs twice', async () => {
		const seating = await seat();
		const entry = await ran(seating.id, 'Ada', 2);

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 1 });
		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });

		const emails = await queued();
		expect(emails).toHaveLength(1);
		expect(emails[0]).toMatchObject({ type: 'waitlist_ended', recipient: 'ada@example.com' });
		expect(emails[0].textBody).toContain('Nous n’avons pas pu vous proposer de place pour Table d’hiver');
		expect(emails[0].textBody).toContain('Votre demande a pris fin.');
		const [row] = await testDb.select().from(waitlist).where(eq(waitlist.id, entry.id));
		expect(row.endedToldAt).toEqual(NOW);
		expect(row.notified).toBe(false);
	});

	it('does nothing for a request that ran out 2 days ago', async () => {
		const seating = await seat();
		await ran(seating.id, 'Bea', 48);

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });
		expect(await queued()).toHaveLength(0);
	});

	it('does nothing when the Seating is already over', async () => {
		const seating = await seat(new Date('2099-01-01T18:00:00Z'));
		await ran(seating.id, 'Cam', 2);

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });
		expect(await queued()).toHaveLength(0);
	});

	it('does nothing for a guest already told of a place', async () => {
		const seating = await seat();
		await ran(seating.id, 'Dan', 2, { notified: true, notifiedAt: NOW });

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });
		expect(await queued()).toHaveLength(0);
	});

	it('does nothing when the bookings of the Seating have closed', async () => {
		const seating = await seat(new Date('2099-01-10T13:00:00Z'), 2);
		await ran(seating.id, 'Eve', 2);

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });
		expect(await queued()).toHaveLength(0);
	});

	it('does nothing for a guest who has booked since, or asked again', async () => {
		const seating = await seat();
		await ran(seating.id, 'Fay', 2);
		await testDb.insert(reservations).values({
			eventSessionId: seating.id,
			guestEmail: ' Fay@Example.com',
			guestName: 'Fay',
			quantity: 2,
			totalAmount: 0,
			depositAmount: 0,
			balanceAmount: 0,
			status: 'confirmed',
			accessToken: 'fay-token',
			expiresAt: NOW,
		});
		await ran(seating.id, 'Gil', 2);
		await ran(seating.id, 'Gil', -100);

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });
		expect(await queued()).toHaveLength(0);
	});

	it('does nothing where no new request can be made', async () => {
		const seating = await seat();
		await ran(seating.id, 'Hal', 2);
		await testDb.update(eventSessions).set({ allowWaitlist: false }).where(eq(eventSessions.id, seating.id));

		expect(await tellEndedWaitlistEntries(NOW)).toEqual({ told: 0 });
	});

	it('lets a guest whose request has ended ask again', async () => {
		const seating = await seat();
		await testDb.insert(waitlist).values({ eventSessionId: seating.id, name: 'Ida', email: 'ida@example.com', expiresAt: new Date(Date.now() - HOUR) });

		await expect(joinWaitlist({ sessionId: seating.id, email: 'ida@example.com', firstName: 'Ida', quantity: 2 })).resolves.toBeDefined();
		await expect(joinWaitlist({ sessionId: seating.id, email: 'ida@example.com', firstName: 'Ida', quantity: 2 })).rejects.toThrow('already');
	});
});

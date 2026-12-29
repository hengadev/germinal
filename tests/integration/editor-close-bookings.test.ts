// @vitest-environment node
/**
 * « Fermer aux réservations » and « Rouvrir » from the event editor: they write at once, and
 * no save of « Dates & séances » undoes or makes a closure.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, events, eventSessions, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

afterAll(async () => {
	await closeTestDatabase();
});

const ADMIN = { id: '00000000-0000-4000-8000-000000000041', email: 'admin41@example.com', role: 'admin', createdAt: new Date() };
const STAFF_ID = '00000000-0000-4000-8000-000000000042';

async function seed() {
	await testDb
		.insert(users)
		.values([
			{ id: ADMIN.id, email: ADMIN.email, firstName: 'Ada', lastName: 'Admin', passwordHash: 'x', role: 'admin' },
			{ id: STAFF_ID, email: 'camille41@example.com', firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'staff' },
		])
		.onConflictDoNothing();
}

async function seedSeating(closedBy: string | null = null) {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			descriptionEn: 'Test',
			descriptionFr: 'Test',
			startDate: new Date('2099-06-01'),
			endDate: new Date('2099-06-01'),
			locationEn: 'Venue',
			locationFr: 'Salle',
			visibility: 'public',
			timeZone: 'Europe/Paris',
		})
		.returning();
	// 19 h 00 in Paris.
	const startTime = new Date('2099-06-01T17:00:00Z');
	const endTime = new Date('2099-06-01T19:00:00Z');
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime, { priceAmount: 20 });
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId,
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startTime,
			endTime,
			totalCapacity: 10,
			availableCapacity: 10,
			published: true,
			...(closedBy !== null && { bookingsClosedAt: new Date('2026-12-25T17:40:00Z'), bookingsClosedBy: closedBy }),
		})
		.returning();
	return { event, seating };
}

async function act(name: 'closeBookings' | 'reopenBookings' | 'saveSeatings', eventId: string, fields: Record<string, string>) {
	const { actions } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
	const body = new FormData();
	for (const [key, value] of Object.entries(fields)) body.set(key, value);
	return (await actions[name]({
		request: new Request(`http://x/admin/events/${eventId}`, { method: 'POST', body }),
		locals: { user: ADMIN },
		params: { id: eventId },
	} as any)) as any;
}

const row = async (id: string) => (await testDb.select().from(eventSessions).where(eq(eventSessions.id, id)))[0];
const entries = (action: string) => testDb.select().from(auditLog).where(eq(auditLog.action, action));
const editor = async (eventId: string) => {
	const { loadSeatingsEditor } = await import('../../src/lib/server/services/event-schedule');
	return (await loadSeatingsEditor(eventId))[0].seatings[0];
};

/** What the tab posts for the saved Seating, its hour or its capacity changed. */
async function save(eventId: string, patch: { capacity?: number } = {}) {
	const { loadSeatingsEditor } = await import('../../src/lib/server/services/event-schedule');
	const services = (await loadSeatingsEditor(eventId)).map((service) => ({
		serviceId: service.serviceId,
		defaultDurationMinutes: service.defaultDurationMinutes,
		seatings: service.seatings.map((s) => ({
			id: s.id,
			start: s.start,
			end: s.end,
			titleEn: s.titleEn,
			titleFr: s.titleFr,
			descriptionEn: s.descriptionEn,
			descriptionFr: s.descriptionFr,
			capacityOverride: patch.capacity ?? null,
			published: s.published,
			allowWaitlist: s.allowWaitlist,
			badgeType: s.badgeType,
		})),
	}));
	const result = await act('saveSeatings', eventId, {
		days: JSON.stringify([{ date: '2099-06-01', kinds: ['dinner'] }]),
		serviceRefs: '[]',
		services: JSON.stringify(services),
		venueCapacity: '',
		bookingOpensAt: '',
		bookingClosesHoursBefore: '',
	});
	expect(result).toMatchObject({ success: expect.any(String) });
}

describe('closing and reopening from the event editor', () => {
	beforeEach(async () => {
		await setupTestDatabase();
		await seed();
	});

	it('gives the editor who closed, and reopens what a Staff member closed', async () => {
		const { event, seating } = await seedSeating(STAFF_ID);
		expect(await editor(event.id)).toMatchObject({ bookingsClosedByName: 'Camille Roussel', ended: false });

		const result = await act('reopenBookings', event.id, { seatingId: seating.id });
		expect(result).toEqual({ success: expect.stringMatching(/^Le dîner de 19\sh\s00 est rouvert aux réservations\.$/) });
		expect(await row(seating.id)).toMatchObject({ bookingsClosedAt: null, bookingsClosedBy: null });
		expect(await entries('seating.reopen_bookings')).toMatchObject([{ adminId: ADMIN.id, entityId: seating.id }]);
	});

	it('gives no name when there is none left', async () => {
		const { event } = await seedSeating(STAFF_ID);
		await testDb.update(eventSessions).set({ bookingsClosedBy: null });
		expect(await editor(event.id)).toMatchObject({ bookingsClosedByName: null, bookingsClosedAt: expect.any(Date) });
	});

	it('closed twice, keeps the first closure and writes the Journal once', async () => {
		const { event, seating } = await seedSeating();
		const sentence = { success: 'Le site ne prend plus de réservation pour cette séance.' };
		expect(await act('closeBookings', event.id, { seatingId: seating.id })).toEqual(sentence);
		const first = await row(seating.id);
		expect(first.bookingsClosedBy).toBe(ADMIN.id);
		expect(await act('closeBookings', event.id, { seatingId: seating.id })).toEqual(sentence);
		expect((await row(seating.id)).bookingsClosedAt).toEqual(first.bookingsClosedAt);
		expect(await entries('seating.close_bookings')).toHaveLength(1);
	});

	it('refuses a time of another Event', async () => {
		const { event } = await seedSeating();
		const other = await seedSeating(STAFF_ID);
		for (const name of ['closeBookings', 'reopenBookings'] as const) {
			expect(await act(name, event.id, { seatingId: other.seating.id })).toMatchObject({ status: 422 });
		}
		expect((await row(other.seating.id)).bookingsClosedBy).toBe(STAFF_ID);
	});

	it('is not undone by a save that follows', async () => {
		const { event, seating } = await seedSeating();
		await act('closeBookings', event.id, { seatingId: seating.id });
		const closed = await row(seating.id);
		await save(event.id, { capacity: 30 });
		expect(await row(seating.id)).toMatchObject({
			totalCapacity: 30,
			bookingsClosedAt: closed.bookingsClosedAt,
			bookingsClosedBy: ADMIN.id,
		});
	});

	it('stays reopened after a save that follows', async () => {
		const { event, seating } = await seedSeating(STAFF_ID);
		await act('reopenBookings', event.id, { seatingId: seating.id });
		await save(event.id, { capacity: 30 });
		expect(await row(seating.id)).toMatchObject({ totalCapacity: 30, bookingsClosedAt: null });
	});
});

// @vitest-environment node
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	auditLog,
	contactSubmissions,
	emailQueue,
	events,
	eventSessions,
	guestNotes,
	reservations,
	sessions,
	tasks,
	users,
	waitlist,
} from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isDevelopment: () => true,
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

const { purgePersonalData, ANONYMISED_EMAIL, ANONYMISED_NAME } = await import(
	'../../src/lib/server/jobs/purge-personal-data'
);

const NOW = new Date('2030-06-01T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const daysBefore = (days: number) => new Date(NOW.getTime() - days * DAY);

afterAll(async () => {
	await closeTestDatabase();
});

beforeEach(async () => {
	await setupTestDatabase();
	await testDb.delete(auditLog);
	await testDb.delete(users);
});

async function seedSession(endedDaysAgo: number) {
	const end = daysBefore(endedDaysAgo);
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Test Event',
			titleFr: 'Événement Test',
			descriptionEn: 'Test',
			descriptionFr: 'Test',
			locationEn: 'Paris',
			locationFr: 'Paris',
			startDate: new Date(end.getTime() - DAY),
			endDate: end,
			visibility: 'public',
		})
		.returning();
	const startTime = new Date(end.getTime() - 4 * 60 * 60 * 1000);
	const [session] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: await seedServiceForSession(testDb, event.id, startTime, end),
			titleEn: 'Session',
			titleFr: 'Session',
			startTime,
			endTime: end,
			totalCapacity: 10,
			availableCapacity: 10,
			published: true,
		})
		.returning();
	return session;
}

async function seedReservation(
	sessionId: string,
	values: Partial<typeof reservations.$inferInsert> = {}
) {
	const [reservation] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: sessionId,
			guestEmail: 'guest@example.com',
			guestName: 'Real Guest',
			guestFirstName: 'Real',
			guestLastName: 'Guest',
			guestPhone: '+33600000000',
			ipAddress: '203.0.113.7',
			userAgent: 'Mozilla/5.0',
			totalAmount: 2500,
			depositAmount: 2500,
			balanceAmount: 0,
			status: 'confirmed',
			accessToken: `atk-${Math.random().toString(36).slice(2, 12)}`,
			expiresAt: NOW,
			createdAt: NOW,
			...values,
		})
		.returning();
	return reservation;
}

async function reservation(id: string) {
	const [row] = await testDb.select().from(reservations).where(eq(reservations.id, id));
	return row;
}

describe('purgePersonalData', () => {
	it('anonymises a reservation one year after its session, keeping the amounts', async () => {
		const old = await seedReservation((await seedSession(366)).id);
		const recent = await seedReservation((await seedSession(300)).id);
		// Guest notes and tags (issue 050) follow the identity out. The shared
		// 'guest@example.com' identity survives (a recent Reservation), so use
		// an email with no Reservation left at all.
		await testDb.insert(guestNotes).values({ email: 'notes@example.com', note: 'n', tags: ['VIP'] });

		const result = await purgePersonalData(NOW);

		expect(result.reservationsAnonymised).toBe(1);
		expect(result.guestNotesDeleted).toBe(1);
		const anonymised = await reservation(old.id);
		expect(anonymised).toMatchObject({
			guestEmail: ANONYMISED_EMAIL,
			guestName: ANONYMISED_NAME,
			guestFirstName: null,
			guestLastName: null,
			guestPhone: null,
			ipAddress: null,
			userAgent: null,
			totalAmount: 2500,
			status: 'confirmed',
		});
		expect((await reservation(recent.id)).guestEmail).toBe('guest@example.com');
	});

	it('takes the first and last names that an earlier run left behind, and touches nobody else', async () => {
		const seating = (await seedSession(400)).id;
		const before = await seedReservation(seating, { guestEmail: ANONYMISED_EMAIL, guestName: ANONYMISED_NAME });
		const recent = await seedReservation((await seedSession(300)).id);

		expect((await purgePersonalData(NOW)).reservationsAnonymised).toBe(0);

		expect(await reservation(before.id)).toMatchObject({ guestName: ANONYMISED_NAME, guestFirstName: null, guestLastName: null });
		expect(await reservation(recent.id)).toMatchObject({ guestName: 'Real Guest', guestFirstName: 'Real', guestLastName: 'Guest' });
	});

	it('anonymises a never-paid reservation 30 days after it expired', async () => {
		const session = await seedSession(-60); // session still in the future
		const abandoned = await seedReservation(session.id, {
			status: 'expired',
			expiresAt: daysBefore(31),
		});
		const fresh = await seedReservation(session.id, {
			status: 'expired',
			expiresAt: daysBefore(10),
		});

		await purgePersonalData(NOW);

		expect((await reservation(abandoned.id)).guestEmail).toBe(ANONYMISED_EMAIL);
		expect((await reservation(fresh.id)).guestEmail).toBe('guest@example.com');
	});

	it('clears IP and user agent after 12 months even before the session ends', async () => {
		const session = await seedSession(-30);
		const booked = await seedReservation(session.id, { createdAt: daysBefore(366) });

		const result = await purgePersonalData(NOW);

		expect(result.technicalDataCleared).toBe(1);
		const row = await reservation(booked.id);
		expect(row.ipAddress).toBeNull();
		expect(row.userAgent).toBeNull();
		expect(row.guestEmail).toBe('guest@example.com');
	});

	it('erases Dietary Requirements and their consent 30 days after the Seating starts, not before (issue 041)', async () => {
		const HOUR = 1 / 24;
		// seedSession takes days since the Seating ended; it started 4 hours earlier.
		const startedDaysAgo = (days: number) => seedSession(days - 4 * HOUR);
		const answer = { dietaryRequirements: 'Allergie aux fruits à coque', dietaryConsentAt: daysBefore(40) };
		const past = await seedReservation((await startedDaysAgo(30 + HOUR)).id, answer);
		const justBefore = await seedReservation((await startedDaysAgo(30 - HOUR)).id, answer);
		const upcoming = await seedReservation((await startedDaysAgo(-5)).id, answer);

		const result = await purgePersonalData(NOW);

		expect(result.dietaryRequirementsErased).toBe(1);
		const erased = await reservation(past.id);
		expect(erased.dietaryRequirements).toBeNull();
		expect(erased.dietaryConsentAt).toBeNull();
		// The rest of the Reservation stays until its own retention.
		expect(erased).toMatchObject({ guestEmail: 'guest@example.com', guestName: 'Real Guest', totalAmount: 2500 });
		for (const kept of [justBefore, upcoming]) {
			const row = await reservation(kept.id);
			expect(row.dietaryRequirements).toBe('Allergie aux fruits à coque');
			expect(row.dietaryConsentAt).toEqual(daysBefore(40));
		}

		// A second run has nothing left to erase.
		expect((await purgePersonalData(NOW)).dietaryRequirementsErased).toBe(0);
	});

	it('erases Dietary Requirements together with the identity of a year-old Reservation', async () => {
		const old = await seedReservation((await seedSession(400)).id, {
			dietaryRequirements: 'Végétarien',
			dietaryConsentAt: daysBefore(420),
		});

		await purgePersonalData(NOW);

		expect(await reservation(old.id)).toMatchObject({
			guestEmail: ANONYMISED_EMAIL,
			dietaryRequirements: null,
			dietaryConsentAt: null,
		});
	});

	it('deletes old waitlist entries, contact messages and sent emails, and nothing recent', async () => {
		const ended = await seedSession(31);
		const upcoming = await seedSession(-10);
		for (const sessionId of [ended.id, upcoming.id]) {
			await testDb.insert(waitlist).values({
				eventSessionId: sessionId,
				email: 'w@example.com',
				name: 'Waiting',
				expiresAt: NOW,
			});
		}
		for (const createdAt of [daysBefore(366), daysBefore(10)]) {
			await testDb.insert(contactSubmissions).values({
				name: 'Someone',
				email: 'c@example.com',
				inquiryType: 'other',
				message: 'Hello',
				createdAt,
			});
		}
		for (const [status, createdAt] of [
			['sent', daysBefore(31)],
			['failed', daysBefore(31)],
			['pending', daysBefore(31)],
			['sent', daysBefore(5)],
		] as const) {
			await testDb.insert(emailQueue).values({
				type: 'ticket_confirmation',
				recipient: 'e@example.com',
				subject: 'Ticket',
				textBody: 'Hi',
				htmlBody: '<p>Hi</p>',
				status,
				createdAt,
			});
		}

		const result = await purgePersonalData(NOW);

		expect(result).toMatchObject({
			waitlistDeleted: 1,
			contactSubmissionsDeleted: 1,
			emailsDeleted: 2,
		});
		expect(await testDb.select().from(waitlist)).toHaveLength(1);
		expect(await testDb.select().from(contactSubmissions)).toHaveLength(1);
		expect(await testDb.select().from(emailQueue)).toHaveLength(2);
	});

	it('is idempotent: a second run changes nothing', async () => {
		await seedReservation((await seedSession(400)).id);
		await purgePersonalData(NOW);

		const second = await purgePersonalData(NOW);

		expect(second).toEqual({
			reservationsAnonymised: 0,
			technicalDataCleared: 0,
			dietaryRequirementsErased: 0,
			waitlistDeleted: 0,
			contactSubmissionsDeleted: 0,
			emailsDeleted: 0,
			teamAccountsAnonymised: 0,
			auditLogDeleted: 0,
			guestNotesDeleted: 0,
			subscribersDeleted: 0,
			giftCardsEmptied: 0,
		});
	});

	async function seedUser(values: Partial<typeof users.$inferInsert>) {
		const [user] = await testDb
			.insert(users)
			.values({
				email: `${Math.random().toString(36).slice(2, 10)}@example.com`,
				firstName: 'Team',
				lastName: 'Member',
				phone: '+33600000001',
				passwordHash: 'hash',
				role: 'staff',
				...values,
			})
			.returning();
		return user;
	}

	it('anonymises a team account a year after deactivation, keeping its row and tasks', async () => {
		const gone = await seedUser({ role: 'user', deactivatedAt: daysBefore(366) });
		const recent = await seedUser({ role: 'user', deactivatedAt: daysBefore(100) });
		const legacy = await seedUser({ role: 'user', updatedAt: daysBefore(400) });
		const active = await seedUser({ role: 'staff', updatedAt: daysBefore(800) });
		const session = await seedSession(-10);
		await testDb.insert(tasks).values({
			eventId: (await testDb.select().from(eventSessions).where(eq(eventSessions.id, session.id)))[0].eventId,
			createdBy: gone.id,
			title: 'Task',
		});
		await testDb.insert(sessions).values({ id: 'sess-gone', userId: gone.id, expiresAt: NOW });

		const result = await purgePersonalData(NOW);

		expect(result.teamAccountsAnonymised).toBe(2);
		const [row] = await testDb.select().from(users).where(eq(users.id, gone.id));
		expect(row).toMatchObject({
			email: `former-${gone.id}@former-member.invalid`,
			firstName: 'Former',
			lastName: 'team member',
			phone: null,
			passwordHash: '!',
		});
		expect(await testDb.select().from(tasks)).toHaveLength(1);
		expect(await testDb.select().from(sessions)).toHaveLength(0);
		for (const kept of [recent, active]) {
			const [r] = await testDb.select().from(users).where(eq(users.id, kept.id));
			expect(r.email).toBe(kept.email);
		}
		const [l] = await testDb.select().from(users).where(eq(users.id, legacy.id));
		expect(l.firstName).toBe('Former');

		expect((await purgePersonalData(NOW)).teamAccountsAnonymised).toBe(0);
	});

	it('takes the name of a party removed at the door out of the Journal after a year, once', async () => {
		const line = { action: 'reservation.remove', entityType: 'reservation', metadata: { guestName: 'Ana Rivière', quantity: 3 } };
		await testDb.insert(auditLog).values([
			{ ...line, createdAt: daysBefore(366) },
			{ ...line, createdAt: daysBefore(30) },
		]);

		expect((await purgePersonalData(NOW)).reservationsAnonymised).toBe(1);
		const lines = await testDb.select().from(auditLog).orderBy(auditLog.createdAt);
		expect(lines.map((l) => l.metadata)).toEqual([{ guestName: 'Anonymised', quantity: 3 }, line.metadata]);
		expect((await purgePersonalData(NOW)).reservationsAnonymised).toBe(0);
	});

	it('takes the name out of an older invitation line when its Reservation loses it, and not before', async () => {
		const invite = async (endedDaysAgo: number) => {
			const session = await seedSession(endedDaysAgo);
			const [reservation] = await testDb
				.insert(reservations)
				.values({ eventSessionId: session.id, guestName: 'Ana Rivière', guestEmail: 'ana@example.com', quantity: 2, totalAmount: 0, status: 'confirmed', accessToken: crypto.randomUUID(), expiresAt: NOW, depositAmount: 0, balanceAmount: 0 })
				.returning();
			await testDb.insert(auditLog).values({
				action: 'reservation.invite',
				entityType: 'reservation',
				entityId: reservation.id,
				metadata: { name: 'Ana Rivière', quantity: 2 },
				createdAt: daysBefore(endedDaysAgo),
			});
			return reservation.id;
		};
		const old = await invite(500);
		const recent = await invite(10);
		// The party was removed since: the line is all there is, and goes by its age.
		await testDb.insert(auditLog).values({
			action: 'reservation.invite',
			entityType: 'reservation',
			entityId: '00000000-0000-4000-8000-000000000001',
			metadata: { name: 'Ana Rivière', quantity: 1 },
			createdAt: daysBefore(500),
		});

		await purgePersonalData(NOW);

		const lines = await testDb.select().from(auditLog);
		expect(Object.fromEntries(lines.map((line) => [line.entityId, line.metadata]))).toEqual({
			[old]: { quantity: 2 },
			[recent]: { name: 'Ana Rivière', quantity: 2 },
			'00000000-0000-4000-8000-000000000001': { quantity: 1 },
		});
	});

	it('deletes audit log entries older than 3 years', async () => {
		for (const createdAt of [daysBefore(3 * 365 + 1), daysBefore(30)]) {
			await testDb.insert(auditLog).values({ action: 'test', entityType: 'event', createdAt });
		}

		const result = await purgePersonalData(NOW);

		expect(result.auditLogDeleted).toBe(1);
		expect(await testDb.select().from(auditLog)).toHaveLength(1);
	});
});

// @vitest-environment node
/**
 * Issue 092 — « Talents »: the projects each Talent is credited on. A
 * Portfolio Event and a Public Event to come count; a Private Event and a
 * Draft never do.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { events, eventSessions, talents } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/jobs/process-email-queue', () => ({
	queueEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/sms', () => ({
	sendWaitlistNotificationSMS: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/stripe', () => ({
	createCheckoutSession: vi.fn().mockResolvedValue({ id: 'cs_test', url: 'https://checkout.stripe.test/mock' }),
	cancelCheckoutSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/ticket-notifications', () => ({
	sendTicketNotifications: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/csrf', () => ({
	validateCsrfToken: () => true,
}));

vi.mock('../../src/lib/server/rate-limit', () => ({
	checkRateLimit: vi.fn().mockResolvedValue({ status: 'allowed' }),
}));

vi.mock('../../src/lib/mock-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/mock-data')>()),
	USE_MOCK_DATA: false,
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
		RESERVATION_EXPIRY_MINUTES: 15,
		STRIPE_SECRET_KEY: 'sk_test_fake',
		STRIPE_WEBHOOK_SECRET: 'whsec_test_fake',
	},
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => true,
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

afterAll(async () => {
	await closeTestDatabase();
});

const NOW = new Date('2026-11-04T12:00:00Z');

async function seedTalent(firstName: string) {
	const [talent] = await testDb
		.insert(talents)
		.values({
			firstName,
			lastName: 'Test',
			roleEn: 'Cook',
			roleFr: 'Cuisinier',
			bioEn: 'Bio',
			bioFr: 'Bio',
			published: true,
		})
		.returning();
	return talent;
}

async function seedEvent({
	visibility,
	day,
	isPortfolio,
	collaborators,
}: {
	visibility: 'draft' | 'private' | 'public';
	day: string;
	isPortfolio: boolean;
	collaborators: { talentId: string; name: string; role: string }[];
}) {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: `${visibility} ${day}`,
			titleFr: `${day} ${visibility}`,
			descriptionEn: 'Test',
			descriptionFr: 'Test',
			startDate: new Date(`${day}T19:00:00Z`),
			endDate: new Date(`${day}T22:00:00Z`),
			locationEn: 'Venue',
			locationFr: 'Salle',
			visibility,
			isPortfolio,
			collaborators: JSON.stringify(collaborators),
		})
		.returning();
	return event;
}

async function seedUpcomingSeating(eventId: string, at: string) {
	const startTime = new Date(at);
	const endTime = new Date(startTime.getTime() + 3 * 3600_000);
	const serviceId = await seedServiceForSession(testDb, eventId, startTime, endTime);
	await testDb.insert(eventSessions).values({
		eventId,
		serviceId,
		titleEn: 'Dinner',
		titleFr: 'Dîner',
		startTime,
		endTime,
		totalCapacity: 10,
		availableCapacity: 10,
		published: true,
		allowWaitlist: true,
	});
}

describe('getTalentCredits', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		await setupTestDatabase();
	});

	it('counts the Portfolio and the Public Events to come, not the Private ones nor the Drafts', async () => {
		const talent = await seedTalent('Margaux');
		const collab = [{ talentId: talent.id, name: 'Margaux Test', role: 'Cook' }];

		const portfolio = await seedEvent({ visibility: 'public', day: '2026-05-10', isPortfolio: true, collaborators: collab });
		const upcoming = await seedEvent({ visibility: 'public', day: '2026-12-20', isPortfolio: false, collaborators: collab });
		await seedUpcomingSeating(upcoming.id, '2026-12-20T19:00:00Z');
		await seedEvent({ visibility: 'private', day: '2026-11-12', isPortfolio: false, collaborators: collab });
		await seedEvent({ visibility: 'draft', day: '2026-11-13', isPortfolio: true, collaborators: collab });

		const { getTalentCredits } = await import('../../src/lib/server/services/talent-credits');
		const credits = await getTalentCredits(NOW);

		expect(credits[talent.id].map((c) => c.eventId)).toEqual([upcoming.id, portfolio.id]);
		expect(credits[talent.id].map((c) => c.upcoming)).toEqual([true, false]);
		expect(credits[talent.id][0].role).toBe('Cook');
	});

	it('gives nothing for a Talent no visible Event credits', async () => {
		const talent = await seedTalent('Antoine');
		await seedEvent({
			visibility: 'private',
			day: '2026-05-10',
			isPortfolio: false,
			collaborators: [{ talentId: talent.id, name: 'Antoine Test', role: 'Wine' }],
		});

		const { getTalentCredits } = await import('../../src/lib/server/services/talent-credits');
		expect(await getTalentCredits(NOW)).toEqual({});
	});
});

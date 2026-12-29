// @vitest-environment node
/**
 * Issue 040 — « Nouvelle réservation »: the Staff portal's invite action
 * creates a free, confirmed comp Reservation on any upcoming published
 * Seating of the Event and emails the Ticket; it refuses a Staff member
 * without the invite permission, another Event's Seating, or a past
 * Seating; and it records an audit-log entry.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, events, eventSessions, reservations } from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

// ---------------------------------------------------------------------------
// Mocks (the same as close-bookings.test.ts)
// ---------------------------------------------------------------------------

vi.mock('../../src/lib/server/jobs/process-email-queue', () => ({
	queueEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/stripe', () => ({
	createCheckoutSession: vi.fn().mockResolvedValue({
		id: 'cs_test_mock_checkout_session',
		url: 'https://checkout.stripe.test/mock',
	}),
	cancelCheckoutSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/ticket-notifications', () => ({
	sendTicketNotifications: vi.fn().mockResolvedValue({ email: true }),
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

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const HOUR = 60 * 60 * 1000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR);

async function seedEvent() {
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
		})
		.returning();
	return event;
}

async function seedSeating(eventId: string, overrides: Partial<typeof eventSessions.$inferInsert> = {}) {
	const startTime = overrides.startTime ?? inHours(48);
	const endTime = overrides.endTime ?? inHours(51);
	const serviceId = await seedServiceForSession(testDb, eventId, startTime, endTime, { priceAmount: 20 });
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId,
			serviceId,
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startTime,
			endTime,
			totalCapacity: 10,
			availableCapacity: 10,
			published: true,
			...overrides,
		})
		.returning();
	return seating;
}

const ADMIN_ID = '00000000-0000-4000-8000-000000000040';
const ADMIN = { id: ADMIN_ID, email: 'admin@example.com', role: 'admin', createdAt: new Date() };

async function seedAdminUser() {
	const { users } = await import('../../src/lib/server/db/schema');
	await testDb
		.insert(users)
		.values({ id: ADMIN_ID, email: `admin-${ADMIN_ID}@example.com`, firstName: 'Admin', lastName: 'Test', passwordHash: 'x', role: 'admin' })
		.onConflictDoNothing();
}

async function inviteViaAction(
	eventId: string,
	seatingId: string,
	overrides: Record<string, string> = {},
	locals: any = { user: ADMIN }
) {
	const { actions } = await import('../../src/routes/(staff)/staff/events/[id]/+page.server');
	const body = new FormData();
	body.set('seatingId', seatingId);
	body.set('name', 'Invité');
	body.set('email', 'invite@example.com');
	body.set('quantity', '2');
	for (const [k, v] of Object.entries(overrides)) body.set(k, v);
	return actions.invite({
		request: new Request(`http://x/staff/events/${eventId}`, { method: 'POST', body }),
		locals,
		params: { id: eventId },
	} as any);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('the invite action (issue 040)', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		await setupTestDatabase();
		await seedAdminUser();
	});

	it('creates a free confirmed comp Reservation, and records an audit entry', async () => {
		const event = await seedEvent();
		const seating = await seedSeating(event.id);

		const result = await inviteViaAction(event.id, seating.id);
		expect(result).toMatchObject({ invited: true, message: 'Invitation créée pour Invité' });

		const [reservation] = await testDb.select().from(reservations).where(eq(reservations.eventSessionId, seating.id));
		expect(reservation).toMatchObject({
			guestEmail: 'invite@example.com',
			guestName: 'Invité',
			status: 'confirmed',
			isComp: true,
			quantity: 2,
			totalAmount: 0,
			depositAmount: 0,
			balanceAmount: 0,
			notificationPreference: 'email'
		});
		const [after] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, seating.id));
		expect(after.availableCapacity).toBe(8);

		const entries = await testDb.select().from(auditLog).where(eq(auditLog.action, 'reservation.invite'));
		expect(entries).toHaveLength(1);
		expect(entries[0].adminId).toBe(ADMIN.id);
		expect(entries[0].entityId).toBe(reservation.id);
		expect(entries[0].metadata).not.toHaveProperty('name');
	});

	it('sent again because no answer came, is created once, and its ticket leaves once', async () => {
		const { sendTicketNotifications } = await import('../../src/lib/server/services/ticket-notifications');
		const event = await seedEvent();
		const seating = await seedSeating(event.id);
		const attempt = crypto.randomUUID();
		const invited = { invited: true, message: 'Invitation créée pour Invité' };

		expect(await inviteViaAction(event.id, seating.id, { attempt })).toMatchObject(invited);
		expect(await inviteViaAction(event.id, seating.id, { attempt })).toEqual(invited);
		// What was changed in between has not left: better to know it.
		const other = await seedSeating(event.id);
		for (const [field, value] of [['quantity', '3'], ['email', 'autre@example.com'], ['name', 'Autre'], ['seatingId', other.id]]) {
			expect(await inviteViaAction(event.id, seating.id, { attempt, [field]: value })).toMatchObject({
				status: 422,
				data: { error: 'L’invitation est déjà partie, sans vos derniers changements.', invite: true },
			});
		}
		expect(await testDb.select().from(reservations)).toMatchObject([{ guestEmail: 'invite@example.com', quantity: 2 }]);
		expect((await testDb.select().from(eventSessions)).map((seat) => seat.availableCapacity)).toEqual([8, 10]);
		expect(sendTicketNotifications).toHaveBeenCalledOnce();

		// Another invitation has a number of its own; a page left open since before has none.
		await inviteViaAction(event.id, seating.id, { attempt: crypto.randomUUID() });
		await inviteViaAction(event.id, seating.id);
		expect(await testDb.select().from(reservations)).toHaveLength(3);
	});

	it.each(['walkIn', 'comp'] as const)('a party made with « %s », sent again by the phone, is recorded once', async (name) => {
		const { actions } = await import('../../src/routes/(staff)/staff/events/[id]/+page.server');
		const today = dayOf(new Date(), 'Europe/Paris');
		const event = await seedEvent();
		const seating = await seedSeating(event.id, { startTime: new Date(`${today}T19:00:00Z`), endTime: new Date(`${today}T21:00:00Z`) });
		const clientId = crypto.randomUUID();
		const send = () => {
			const body = new FormData();
			for (const [k, v] of Object.entries({ seatingId: seating.id, firstName: 'Alma', lastName: 'Costa', quantity: '2', clientId })) body.set(k, v);
			return actions[name]({ request: new Request(`http://x/staff/events/${event.id}`, { method: 'POST', body }), locals: { user: ADMIN }, params: { id: event.id } } as any);
		};
		// The second answer says of the party what the first one said.
		const first = await send();
		expect(first).toMatchObject({ saved: { message: expect.stringContaining('Alma Costa') } });
		expect(await send()).toEqual(first);
		expect(await testDb.select().from(reservations)).toHaveLength(1);
	});

	it('keeps the language picked for the Guest: French, unless it is English', async () => {
		const event = await seedEvent();
		const seating = await seedSeating(event.id);
		await inviteViaAction(event.id, seating.id, { name: 'Alice', locale: 'en' });
		await inviteViaAction(event.id, seating.id, { name: 'Bruno', locale: 'fr' });
		// A page left open since before the choice was there.
		await inviteViaAction(event.id, seating.id, { name: 'Chloé' });

		const rows = await testDb.select({ name: reservations.guestName, locale: reservations.locale }).from(reservations);
		expect(Object.fromEntries(rows.map(({ name, locale }) => [name, locale]))).toEqual({ Alice: 'en', Bruno: 'fr', Chloé: 'fr' });
	});

	it('refuses a Staff member without the invite permission', async () => {
		const event = await seedEvent();
		const seating = await seedSeating(event.id);
		const result = await inviteViaAction(event.id, seating.id, {}, { user: null });
		expect(result).toMatchObject({ status: 401 });

		// A Staff member whose Bar role (['tasks']) holds no invite permission.
		const { users, staffRoles, eventStaff } = await import('../../src/lib/server/db/schema');
		const [staffUser] = await testDb
			.insert(users)
			.values({ email: `staff-${ADMIN_ID}@example.com`, firstName: 'S', lastName: 'Taff', passwordHash: 'x', role: 'staff' })
			.returning();
		const [bar] = await testDb.select({ id: staffRoles.id }).from(staffRoles).where(eq(staffRoles.name, 'Bar'));
		await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: bar.id });
		const refused = await inviteViaAction(event.id, seating.id, {}, { user: staffUser });
		expect(refused).toMatchObject({ status: 403 });
		const rows = await testDb.select().from(reservations);
		expect(rows).toHaveLength(0);
	});

	it('refuses a Seating of another Event', async () => {
		const eventA = await seedEvent();
		const eventB = await seedEvent();
		const seatingB = await seedSeating(eventB.id);
		const result = await inviteViaAction(eventA.id, seatingB.id);
		expect(result).toMatchObject({ status: 422 });
		const rows = await testDb.select().from(reservations);
		expect(rows).toHaveLength(0);
	});

	it('refuses a past Seating', async () => {
		const event = await seedEvent();
		const past = await seedSeating(event.id, { startTime: inHours(-48), endTime: inHours(-45) });
		const result = await inviteViaAction(event.id, past.id);
		expect(result).toMatchObject({ status: 422 });
		const rows = await testDb.select().from(reservations);
		expect(rows).toHaveLength(0);
	});

	it('creates the invitation on a full Seating and reports the overflow (issue 045)', async () => {
		const event = await seedEvent();
		const full = await seedSeating(event.id, { availableCapacity: 0 });
		const result = await inviteViaAction(event.id, full.id);
		expect(result).toMatchObject({
			invited: true,
			message: 'Invitation créée pour Invité, 2 places au-delà de la capacité'
		});
		const [reservation] = await testDb.select().from(reservations).where(eq(reservations.eventSessionId, full.id));
		expect(reservation).toMatchObject({ status: 'confirmed', isComp: true, quantity: 2 });
		// The counter is floored at 0.
		const [after] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, full.id));
		expect(after.availableCapacity).toBe(0);
	});

	it('requires a name and a valid email', async () => {
		const event = await seedEvent();
		const seating = await seedSeating(event.id);
		expect(await inviteViaAction(event.id, seating.id, { name: '' })).toMatchObject({ status: 400 });
		expect(await inviteViaAction(event.id, seating.id, { email: 'pas-un-email' })).toMatchObject({ status: 400 });
	});
});

describe('the phone number of an invited guest', () => {
	beforeEach(async () => {
		vi.clearAllMocks();
		await setupTestDatabase();
		await seedAdminUser();
	});

	/** « Nouvelle réservation » in Admin: the same invitation, from its own page. */
	async function inviteInAdmin(_eventId: string, seatingId: string, { phone }: { phone: string }) {
		const { actions } = await import('../../src/routes/(admin)/admin/reservations/new/+page.server');
		const body = new FormData();
		for (const [k, v] of Object.entries({ sessionId: seatingId, firstName: 'Alice', lastName: 'Martin', email: 'invite@example.com', quantity: '2', phone })) body.set(k, v);
		return actions.create({ request: new Request('http://x/admin/reservations/new', { method: 'POST', body }), locals: { user: ADMIN } } as any);
	}

	it.each([
		['the staff app', inviteViaAction],
		['the admin app', inviteInAdmin],
	])('in %s, is kept as typed, or refused with how to write it', async (_app, invite) => {
		const event = await seedEvent();
		const seating = await seedSeating(event.id);

		const refused = await invite(event.id, seating.id, { phone: '06 12 34' });
		expect(refused).toMatchObject({ status: 400, data: { error: expect.stringContaining('Numéro non valide.') } });
		expect(await testDb.select().from(reservations)).toHaveLength(0);

		await invite(event.id, seating.id, { phone: '06.12.34.56.78' });
		expect(await testDb.select().from(reservations)).toMatchObject([{ guestPhone: '06.12.34.56.78', status: 'confirmed' }]);
	});
});

describe('the invite permission (issue 040)', () => {
	beforeEach(async () => {
		await setupTestDatabase();
	});

	it('lists only upcoming published Seatings of this Event', async () => {
		const { upcomingSeatingsForInvitation } = await import('../../src/lib/server/services/staff-portal');
		const event = await seedEvent();
		const other = await seedEvent();
		const upcoming = await seedSeating(event.id);
		await seedSeating(event.id, { published: false });
		await seedSeating(event.id, { startTime: inHours(-48), endTime: inHours(-45) });
		await seedSeating(other.id);

		const seatings = await upcomingSeatingsForInvitation(event.id);
		expect(seatings).toHaveLength(1);
		expect(seatings[0]).toMatchObject({ id: upcoming.id, remaining: 10 });
	});
});

// @vitest-environment node
//
// « Modifier » on the page of a Reservation: an Admin corrects who the Guest is. Only what they
// changed is written, the allergy with its consent, and the Journal never keeps a value. The
// kitchen, the list of arrivals, the scan and the page of the client read the new values.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, events, eventSessions, reservations, users } from '../../src/lib/server/db/schema';
import { staffAccess } from '../../src/lib/staff/access';
import { dayOf } from '../../src/lib/utils/event-time';
import { guestKeyFromEmail } from '../../src/lib/utils/guest-email';
import {
	closeTestDatabase,
	getTestDatabase,
	seedServiceForSession,
	setupTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

const { env } = vi.hoisted(() => ({
	env: { USE_MOCK_DATA: false, PUBLIC_URL: 'https://germinalstudio.co' } as Record<string, unknown>,
}));
vi.mock('../../src/lib/server/env', () => ({
	env: Object.assign(env, { DATABASE_URL: TEST_DATABASE_URL }),
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));

const texting = { TWILIO_ACCOUNT_SID: 'AC-account', TWILIO_API_KEY_SID: 'SK-key', TWILIO_API_KEY_SECRET: 'secret', TWILIO_PHONE_NUMBER: 'Germinal' };
const ZONE = 'Europe/Paris';
const now = new Date();
const today = dayOf(now, ZONE);
const ALLERGY = 'Allergie aux arachides (1 personne)';

let locals: { user: { id: string; role: 'admin' } };
let eventId: string;
let seatingId: string;

beforeEach(async () => {
	vi.restoreAllMocks();
	Object.assign(env, texting);
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	locals = { user: { id: admin.id, role: 'admin' } };
	const startTime = new Date(`${today}T19:00:00Z`);
	const endTime = new Date(`${today}T21:00:00Z`);
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: startTime, endDate: endTime, visibility: 'public', timeZone: ZONE })
		.returning();
	eventId = event.id;
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId, serviceId, startTime, endTime, totalCapacity: 40, availableCapacity: 36 })
		.returning();
	seatingId = seating.id;
});
afterAll(async () => {
	await closeTestDatabase();
});

async function booked(more: Partial<typeof reservations.$inferInsert> = {}) {
	const [row] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId,
			guestEmail: 'greta@example.com',
			guestName: 'Greta Olsen',
			guestFirstName: 'Greta',
			guestLastName: 'Olsen',
			quantity: 2,
			totalAmount: 0,
			depositAmount: 0,
			balanceAmount: 0,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(now.getTime() + 3600 * 1000),
			...more,
		})
		.returning();
	return row;
}

type Row = Awaited<ReturnType<typeof booked>>;
type Fields = { firstName: string; lastName: string; email: string; phone: string; dietary: string };

const row = async (id: string) => (await testDb.select().from(reservations).where(eq(reservations.id, id)))[0];
const journal = async () =>
	(await testDb.select().from(auditLog)).map(({ action, adminId, entityId, metadata }) => ({ action, adminId, entityId, metadata }));

/** What the page of this Reservation shows in the form. */
const shownBy = (r: Row): Fields => ({
	firstName: r.guestFirstName ?? '',
	lastName: r.guestLastName ?? '',
	email: r.guestEmail ?? '',
	phone: r.guestPhone ?? '',
	dietary: r.dietaryRequirements ?? '',
});

/** « Enregistrer » on a page that showed `page`, after typing `typed`. The box is as the page had it, unless said. */
async function save(page: Row, typed: Partial<Fields>, consent = !!page.dietaryRequirements) {
	const { actions } = await import('../../src/routes/(admin)/admin/reservations/[id]/+page.server');
	const body = new FormData();
	const shown = shownBy(page);
	for (const [name, value] of Object.entries(shown)) body.set(`shown_${name}`, value);
	for (const [name, value] of Object.entries({ ...shown, ...typed })) body.set(name, value);
	if (consent) body.set('dietaryConsent', 'on');
	return actions.correct({ params: { id: page.id }, request: new Request('http://x', { method: 'POST', body }), locals } as never);
}

const saved = { success: true, message: 'Informations enregistrées.' };
const changedLine = (id: string, changed: string[]) => ({
	action: 'reservation.details_corrected',
	adminId: locals.user.id,
	entityId: id,
	metadata: { changed },
});

describe('each field', () => {
	it('the name, in its two parts and whole', async () => {
		const page = await booked();
		expect(await save(page, { firstName: ' Grete ', lastName: 'Olsson' })).toMatchObject({ ...saved, emailChanged: false });
		expect(await row(page.id)).toMatchObject({ guestFirstName: 'Grete', guestLastName: 'Olsson', guestName: 'Grete Olsson' });
		expect(await journal()).toEqual([changedLine(page.id, ['name'])]);
	});

	it('a name kept whole only is split, and written in its parts', async () => {
		const page = await booked({ guestFirstName: null, guestLastName: null });
		await save({ ...page, guestFirstName: 'Greta', guestLastName: 'Olsen' }, { lastName: 'Olsson' });
		expect(await row(page.id)).toMatchObject({ guestFirstName: 'Greta', guestLastName: 'Olsson', guestName: 'Greta Olsson' });
	});

	it('the email, in small letters, and said so that the Ticket can be offered', async () => {
		const page = await booked();
		expect(await save(page, { email: ' Greta.Olsen@Example.com ' })).toMatchObject({
			...saved,
			emailChanged: true,
			email: 'greta.olsen@example.com',
		});
		expect(await row(page.id)).toMatchObject({ guestEmail: 'greta.olsen@example.com', accessToken: page.accessToken });
		expect(await journal()).toEqual([changedLine(page.id, ['email'])]);
	});

	it('the phone', async () => {
		const page = await booked();
		await save(page, { phone: '06 12 34 56 78' });
		expect(await row(page.id)).toMatchObject({ guestPhone: '06 12 34 56 78' });
		expect(await journal()).toEqual([changedLine(page.id, ['phone'])]);
	});

	it('nothing typed: nothing written, nothing noted', async () => {
		const page = await booked();
		expect(await save(page, { email: 'GRETA@example.com' })).toMatchObject({ ...saved, emailChanged: false });
		expect(await journal()).toEqual([]);
		expect((await row(page.id)).updatedAt).toEqual(page.updatedAt);
	});

	it.each([
		['no name at all', { firstName: '', lastName: '' }, 'firstName'],
		['an address that cannot be right', { email: 'greta@' }, 'email'],
		['a number that cannot be right', { phone: '06 12' }, 'phone'],
		['no email and no mobile', { email: '' }, 'email'],
		['no email and a landline', { email: '', phone: '01 42 68 53 00' }, 'email'],
		['an allergy too long', { dietary: 'a'.repeat(501) }, 'dietary'],
	])('is refused with %s, and nothing is written', async (_what, typed, field) => {
		const page = await booked();
		expect(await save(page, typed, true)).toMatchObject({ status: 400, data: { field, error: expect.any(String) } });
		expect(await row(page.id)).toEqual(page);
		expect(await journal()).toEqual([]);
	});

	it('the email may go when a mobile is left, and texts follow', async () => {
		const page = await booked({ guestPhone: '06 12 34 56 78', notificationPreference: 'email' });
		expect(await save(page, { email: '' })).toMatchObject({ ...saved, emailChanged: true, email: null });
		expect(await row(page.id)).toMatchObject({ guestEmail: null, notificationPreference: 'sms' });

		// The address comes back: the texts stay.
		await save(await row(page.id), { email: 'greta@example.com' });
		expect(await row(page.id)).toMatchObject({ notificationPreference: 'both' });
	});

	it('the email may not go where texts are off', async () => {
		env.TWILIO_PHONE_NUMBER = '';
		const page = await booked({ guestPhone: '06 12 34 56 78' });
		expect(await save(page, { email: '' })).toMatchObject({ status: 400, data: { field: 'email' } });
	});

	it('the mobile of a Guest without an email may not go', async () => {
		const page = await booked({ guestEmail: null, guestPhone: '06 12 34 56 78' });
		expect(await save(page, { phone: '' })).toMatchObject({ status: 400, data: { field: 'phone' } });
		expect(await row(page.id)).toMatchObject({ guestPhone: '06 12 34 56 78' });
	});

	it('a Guest who came without a booking may be left with neither', async () => {
		const page = await booked({ origin: 'walk_in', guestPhone: '06 12 34 56 78' });
		expect(await save(page, { email: '', phone: '' })).toMatchObject(saved);
		expect(await row(page.id)).toMatchObject({ guestEmail: null, guestPhone: null });
	});

	it('the name can be corrected where the contact was already missing', async () => {
		const page = await booked({ guestEmail: null });
		expect(await save(page, { lastName: 'Olsson' })).toMatchObject(saved);
	});

	it('an email that another client uses: the Reservation joins that client', async () => {
		await booked({ guestEmail: 'ingrid@example.com', guestName: 'Ingrid Berg', guestFirstName: 'Ingrid', guestLastName: 'Berg' });
		const page = await booked();

		expect(await save(page, { email: 'ingrid@example.com' })).toMatchObject(saved);

		const { getGuest } = await import('../../src/lib/server/services/guest-summary');
		expect((await getGuest(guestKeyFromEmail('ingrid@example.com')!))!.reservations).toHaveLength(2);
		expect(await getGuest(guestKeyFromEmail('greta@example.com')!)).toBeNull();
	});

	it('a client who was erased is not written again', async () => {
		const page = await booked({ guestEmail: 'anonymised@invalid', guestName: 'Anonymised', guestFirstName: null, guestLastName: null, status: 'cancelled' });
		expect(await save(page, { firstName: 'Greta', lastName: 'Olsen', phone: '06 12 34 56 78' })).toMatchObject({
			status: 400,
			data: { error: 'Les informations de ce client ont été effacées : elles ne peuvent plus être modifiées.' },
		});
		expect(await row(page.id)).toEqual(page);
		expect(await journal()).toEqual([]);
	});

	it('a cancelled Reservation still lets the name and the contact be corrected', async () => {
		const page = await booked({ status: 'cancelled' });
		expect(await save(page, { firstName: 'Grete', email: 'grete@example.com', phone: '06 12 34 56 78' })).toMatchObject(saved);
		expect(await row(page.id)).toMatchObject({ status: 'cancelled', guestName: 'Grete Olsen', guestEmail: 'grete@example.com' });
	});
});

describe('the allergy and its consent', () => {
	it('is written with the instant of the consent', async () => {
		const page = await booked();
		expect(await save(page, { dietary: `${ALLERGY}\r\n` }, true)).toMatchObject(saved);
		expect(await row(page.id)).toMatchObject({ dietaryRequirements: ALLERGY, dietaryConsentAt: expect.any(Date) });
		expect(await journal()).toEqual([changedLine(page.id, ['allergy'])]);
	});

	it('is refused without the box, and nothing is written', async () => {
		const page = await booked();
		expect(await save(page, { dietary: ALLERGY, lastName: 'Olsson' }, false)).toMatchObject({
			status: 400,
			data: { field: 'dietaryConsent' },
		});
		expect(await row(page.id)).toEqual(page);
	});

	it('untouched, keeps the instant of its consent', async () => {
		const given = new Date('2026-12-01T10:00:00Z');
		const page = await booked({ dietaryRequirements: ALLERGY, dietaryConsentAt: given });
		await save(page, { lastName: 'Olsson' });
		expect(await row(page.id)).toMatchObject({ dietaryRequirements: ALLERGY, dietaryConsentAt: given });
	});

	it('emptied, leaves with its consent', async () => {
		const page = await booked({ dietaryRequirements: ALLERGY, dietaryConsentAt: new Date() });
		expect(await save(page, { dietary: '' })).toMatchObject(saved);
		expect(await row(page.id)).toMatchObject({ dietaryRequirements: null, dietaryConsentAt: null });
	});

	it('never reaches the log or the answer when the database fails', async () => {
		const { logger } = await import('../../src/lib/server/logger');
		const logged = vi.spyOn(logger, 'error');
		const page = await booked();

		// Postgres keeps no NUL: the update fails, with the whole row in what it says.
		const answer = await save(page, { dietary: `${ALLERGY}\u0000` }, true);

		expect(answer).toMatchObject({ status: 400 });
		expect(logged).toHaveBeenCalledTimes(1);
		expect(JSON.stringify([answer, logged.mock.calls])).not.toContain('arachides');
	});
});

describe('two Admins at once', () => {
	it('the second one does not put back what they did not touch', async () => {
		// Both opened the page before either saved.
		const page = await booked();
		await save(page, { phone: '06 12 34 56 78', dietary: ALLERGY }, true);

		expect(await save(page, { lastName: 'Olsson' })).toMatchObject(saved);

		expect(await row(page.id)).toMatchObject({
			guestName: 'Greta Olsson',
			guestPhone: '06 12 34 56 78',
			dietaryRequirements: ALLERGY,
		});
	});

	it('one part of the name each', async () => {
		const page = await booked();
		await save(page, { firstName: 'Grete' });
		await save(page, { lastName: 'Olsson' });
		expect(await row(page.id)).toMatchObject({ guestName: 'Grete Olsson' });
	});
});

it('the Journal holds no value', async () => {
	const page = await booked();
	await save(page, { firstName: 'Grete', email: 'grete@example.com', phone: '06 12 34 56 78', dietary: ALLERGY }, true);

	const lines = await testDb.select().from(auditLog);
	expect(lines.map((l) => l.metadata)).toEqual([{ changed: ['name', 'email', 'phone', 'allergy'] }]);
	const written = JSON.stringify(lines);
	for (const value of ['Grete', 'grete@', '06 12', 'arachides']) expect(written).not.toContain(value);
});

it('the kitchen, the list of arrivals, the scan and the client’s page read the new values', async () => {
	const page = await booked();
	await save(page, { firstName: 'Grete', email: 'grete@example.com', phone: '06 12 34 56 78', dietary: ALLERGY }, true);

	const { getDayGuestList, lookupTicket } = await import('../../src/lib/server/services/day-guest-list');
	const access = staffAccess({ kind: 'admin' }, [today], ZONE, now);
	const corrected = { guestName: 'Grete Olsen', dietaryRequirements: ALLERGY, guestEmail: 'grete@example.com', guestPhone: '06 12 34 56 78' };
	const listed = (await getDayGuestList(access, eventId))!.seatings[0].parties[0];
	const scanned = await lookupTicket(access, eventId, page.accessToken);
	for (const party of [listed, scanned!]) {
		expect(JSON.stringify(party)).toContain(corrected.guestName);
		expect(JSON.stringify(party)).toContain(ALLERGY);
		expect(JSON.stringify(party)).toContain(corrected.guestPhone);
	}

	const { getGuest } = await import('../../src/lib/server/services/guest-summary');
	expect(await getGuest(guestKeyFromEmail(corrected.guestEmail)!)).toMatchObject({ name: corrected.guestName, phone: corrected.guestPhone });
});

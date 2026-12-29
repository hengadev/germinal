// @vitest-environment node
//
// « Renvoyer le billet » on the page of a Reservation: it leaves by email, by text or both, only
// for a confirmed Reservation whose meal is not over. The Journal keeps each sending, and the
// page shows the last one. Brevo is asked while the Admin waits.
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLog, emailQueue, events, eventSessions, reservations, users } from '../../src/lib/server/db/schema';
import {
	closeTestDatabase,
	getTestDatabase,
	seedServiceForSession,
	setupTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

const { env, sendBrevoEmail } = vi.hoisted(() => ({
	env: {
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'https://germinalstudio.co',
		BREVO_API_KEY: 'key',
		SMTP_FROM_EMAIL: 'noreply@germinalstudio.co',
		SMTP_FROM_NAME: 'Germinal',
		CONTACT_EMAIL: 'contact@germinalstudio.co',
	} as Record<string, unknown>,
	sendBrevoEmail: vi.fn(async (_key: string, _email: { to: { email: string }[] }) => 'message-1'),
}));
vi.mock('../../src/lib/server/env', () => ({
	env: Object.assign(env, { DATABASE_URL: TEST_DATABASE_URL }),
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => true,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/services/brevo', () => ({ sendBrevoEmail }));
vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

// The service asks Node for Twilio, not Vite: that is where its place is taken.
const { cache, resolve } = createRequire(import.meta.url);
const sendText = vi.fn(async (_text: { to: string; body: string }) => ({}));
cache[resolve('twilio')] = { exports: () => ({ messages: { create: sendText } }) } as unknown as NodeJS.Module;

const EMAIL = 'helene@example.com';
const MOBILE = '06 12 34 56 78';
const texting = { TWILIO_ACCOUNT_SID: 'AC-account', TWILIO_API_KEY_SID: 'SK-key', TWILIO_API_KEY_SECRET: 'secret', TWILIO_PHONE_NUMBER: 'Germinal' };
const START = new Date('2027-01-22T18:30:00Z');
const END = new Date('2027-01-22T21:30:00Z');

let locals: { user: { id: string; role: 'admin' } };
let seatingId: string;

beforeEach(async () => {
	vi.clearAllMocks();
	vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-08T10:00:00Z') });
	Object.assign(env, texting);
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	locals = { user: { id: admin.id, role: 'admin' } };
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Winter table', titleFr: 'Table d’hiver', startDate: START, endDate: END, visibility: 'public', timeZone: 'Europe/Paris' })
		.returning();
	const serviceId = await seedServiceForSession(testDb, event.id, START, END);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime: START, endTime: END, totalCapacity: 20, availableCapacity: 18 })
		.returning();
	seatingId = seating.id;
});
afterEach(() => {
	vi.useRealTimers();
});
afterAll(async () => {
	await closeTestDatabase();
});

async function booked(more: Partial<typeof reservations.$inferInsert> = {}) {
	const [row] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId,
			guestEmail: EMAIL,
			guestName: 'Hélène Faure',
			locale: 'fr',
			quantity: 2,
			totalAmount: 0,
			depositAmount: 0,
			balanceAmount: 0,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: START,
			...more,
		})
		.returning();
	return row.id;
}

const page = () => import('../../src/routes/(admin)/admin/reservations/[id]/+page.server');
const sendAgain = async (id: string) => (await page()).actions.reminder({ params: { id }, request: new Request('http://x'), locals } as never);
const loaded = async (id: string) => (await (await page()).load({ params: { id }, locals } as never)) as {
	ticket: { resendable: boolean; ways: { email: string | null; sms: string | null }; lastSent: { at: string; by: string | null } | null };
};
const emailed = () => sendBrevoEmail.mock.calls.map(([, email]) => email.to[0].email);
const texted = () => sendText.mock.calls.map(([{ to }]) => to);
const journal = async () => (await testDb.select().from(auditLog)).map(({ action, adminId, metadata }) => ({ action, adminId, metadata }));
const line = (ways: string[]) => ({ action: 'reservation.ticket_sent', adminId: locals.user.id, metadata: { ways } });

describe('the Ticket sent again', () => {
	it('by email, taken by Brevo before the answer, and noted', async () => {
		const id = await booked();
		expect(await loaded(id)).toMatchObject({ ticket: { resendable: true, ways: { email: EMAIL, sms: null }, lastSent: null } });

		expect(await sendAgain(id)).toEqual({ success: true, message: `Billet envoyé à ${EMAIL}` });

		expect(emailed()).toEqual([EMAIL]);
		expect(texted()).toEqual([]);
		expect(await testDb.select().from(emailQueue)).toMatchObject([{ recipient: EMAIL, status: 'sent', type: 'ticket_confirmation' }]);
		expect(await journal()).toEqual([line(['email'])]);
		expect((await loaded(id)).ticket.lastSent).toMatchObject({ by: 'Camille Roussel' });
	});

	it('by email and by text, for a Guest who wants both', async () => {
		const id = await booked({ guestPhone: MOBILE, notificationPreference: 'both' });

		expect(await sendAgain(id)).toEqual({ success: true, message: `Billet envoyé à ${EMAIL}` });

		expect(texted()).toEqual(['+33612345678']);
		expect(await journal()).toEqual([line(['email', 'sms'])]);
	});

	it('says that the text stayed, when the email left without it', async () => {
		const id = await booked({ guestPhone: MOBILE, notificationPreference: 'both' });
		sendText.mockRejectedValueOnce(new Error('21408: country not opened'));

		expect(await sendAgain(id)).toEqual({ success: true, message: `Billet envoyé à ${EMAIL}. Le SMS n’est pas parti.` });
		expect(await journal()).toEqual([line(['email'])]);
	});

	it('by text, without an email', async () => {
		const id = await booked({ guestEmail: null, guestPhone: MOBILE, notificationPreference: 'sms' });

		const answer = (await sendAgain(id)) as { message: string };

		expect(answer.message.replace(/\s/g, ' ')).toBe(`Billet envoyé par SMS au ${MOBILE}`);
		expect(emailed()).toEqual([]);
		expect(await journal()).toEqual([line(['sms'])]);
	});

	it.each([
		['neither an email nor a mobile', { guestEmail: null }],
		['a landline alone', { guestEmail: null, guestPhone: '01 42 68 53 00' }],
	])('has nowhere to go with %s', async (_what, more) => {
		const id = await booked(more);
		expect((await loaded(id)).ticket.ways).toEqual({ email: null, sms: null });

		expect(await sendAgain(id)).toMatchObject({ status: 400, data: { error: 'Le billet n’est pas parti.' } });
		expect(await journal()).toEqual([]);
	});

	it('is not there once the meal is over', async () => {
		const id = await booked();
		vi.setSystemTime(new Date(+END + 60_000));
		expect((await loaded(id)).ticket.resendable).toBe(false);

		expect(await sendAgain(id)).toMatchObject({ status: 400, data: { error: 'Ce billet ne peut plus être renvoyé. Rechargez la page.' } });
		expect(emailed()).toEqual([]);
		expect(await journal()).toEqual([]);
	});

	it('is still there during the meal', async () => {
		const id = await booked();
		vi.setSystemTime(new Date(+START + 60_000));
		expect(await sendAgain(id)).toMatchObject({ success: true });
	});

	it.each(['pending', 'cancelled', 'expired'] as const)('is not there for a %s Reservation', async (status) => {
		const id = await booked({ status });
		expect((await loaded(id)).ticket.resendable).toBe(false);
		expect(await sendAgain(id)).toMatchObject({ status: 400 });
		expect(emailed()).toEqual([]);
	});

	it('that Brevo does not take has not left: said, not noted, and not tried again later', async () => {
		const id = await booked({ guestPhone: MOBILE, notificationPreference: 'both' });
		sendBrevoEmail.mockRejectedValueOnce(Object.assign(new Error('Brevo answered 401: unauthorized'), { status: 401 }));

		expect(await sendAgain(id)).toMatchObject({ status: 400, data: { error: 'Le billet n’est pas parti.' } });

		// The text would have said that the email had just left.
		expect(texted()).toEqual([]);
		expect(await journal()).toEqual([]);
		expect(await testDb.select().from(emailQueue)).toMatchObject([{ status: 'failed' }]);
		const { processEmailQueue } = await import('../../src/lib/server/jobs/process-email-queue');
		await processEmailQueue();
		expect(sendBrevoEmail).toHaveBeenCalledTimes(1);
	});

	it('that Brevo never answered for may have left: said so, and not noted as sent', async () => {
		const id = await booked();
		sendBrevoEmail.mockRejectedValueOnce(new Error('Brevo unreachable: The operation was aborted due to timeout'));

		expect(await sendAgain(id)).toMatchObject({
			status: 400,
			data: { error: 'Le service d’envoi n’a pas répondu : l’email est peut-être parti.' },
		});
		expect(await journal()).toEqual([]);
	});
});

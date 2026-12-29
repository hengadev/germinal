// @vitest-environment node
/**
 * « Nouvelle invitation » in Admin: the Ticket leaves for what was typed, the
 * address, the mobile, or both, in the language picked for the Guest, and the
 * answer says how it left. « Renvoyer le billet » then reaches a Guest who has no
 * email. Stand-ins take the place of Twilio and of the email queue: nothing is
 * sent.
 */
import { createRequire } from 'node:module';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, reservations } from '../../src/lib/server/db/schema';
import {
	closeTestDatabase,
	getTestDatabase,
	seedServiceForSession,
	setupTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

const { env, queueEmail } = vi.hoisted(() => ({
	env: {
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'https://germinalstudio.co',
		TWILIO_ACCOUNT_SID: 'AC-account',
		TWILIO_API_KEY_SID: 'SK-key',
		TWILIO_API_KEY_SECRET: 'secret',
		TWILIO_PHONE_NUMBER: 'Germinal',
	} as Record<string, unknown>,
	queueEmail: vi.fn(async (_email: { recipient: string; subject: string }) => {}),
}));
vi.mock('../../src/lib/server/env', () => ({
	env: Object.assign(env, { DATABASE_URL: TEST_DATABASE_URL }),
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => true,
	isDevelopment: () => true,
}));
// Sent again, the email goes at once: the same list of what left, for both ways in.
vi.mock('../../src/lib/server/jobs/process-email-queue', () => ({ queueEmail, sendEmailNow: queueEmail }));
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

const locals = { user: { id: '00000000-0000-4000-8000-000000000045', email: 'admin@example.com', role: 'admin', createdAt: new Date() } };

type Seating = typeof eventSessions.$inferSelect;
let eventId: string;
let seating: Seating;

/** A Seating of the Event, on the clock of Tokyo, where it takes place. */
async function addSeating(inTokyo: string, more: Partial<typeof eventSessions.$inferInsert> = {}): Promise<Seating> {
	const startTime = new Date(`${inTokyo}:00+09:00`);
	const endTime = new Date(+startTime + 3 * 60 * 60 * 1000);
	const serviceId = await seedServiceForSession(testDb, eventId, startTime, endTime, { priceAmount: 5500 });
	const [row] = await testDb
		.insert(eventSessions)
		.values({ eventId, serviceId, startTime, endTime, totalCapacity: 10, availableCapacity: 10, published: true, ...more })
		.returning();
	return row;
}

beforeEach(async () => {
	vi.clearAllMocks();
	// Two weeks before the dinner. The clock of the database goes on.
	vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-08T10:00:00Z') });
	env.TWILIO_PHONE_NUMBER = 'Germinal';
	await setupTestDatabase();
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Winter table',
			titleFr: 'Table d’hiver',
			startDate: new Date('2027-01-22'),
			endDate: new Date('2027-01-23'),
			locationEn: 'Tokyo',
			locationFr: 'Tokyo',
			timeZone: 'Asia/Tokyo',
			visibility: 'public',
		})
		.returning();
	eventId = event.id;
	seating = await addSeating('2027-01-22T19:30');
});
afterEach(() => {
	vi.useRealTimers();
});
afterAll(async () => {
	await closeTestDatabase();
});

const EMAIL = 'alice@example.com';
const MOBILE = '06.12.34.56.78';
const LANDLINE = '01 42 68 53 00';

/** Sends the form. A field that is `undefined` is not in it, like a box that is not ticked. */
async function invite(typed: Record<string, string | undefined>) {
	const { actions } = await import('../../src/routes/(admin)/admin/reservations/new/+page.server');
	const body = new FormData();
	const form = { sessionId: seating.id, firstName: 'Alice', lastName: 'Martin', email: '', phone: '', quantity: '1', locale: 'fr', ...typed };
	for (const [name, value] of Object.entries(form)) if (value !== undefined) body.set(name, value);
	return actions.create({ request: new Request('http://x/admin/reservations/new', { method: 'POST', body }), locals } as never);
}

const booked = () => testDb.select().from(reservations);
const emails = () => queueEmail.mock.calls.map(([{ recipient, subject }]) => [recipient, subject]);
const texts = () => sendText.mock.calls.map(([{ to, body }]) => [to, body]);
/** The numbers of a message are written with spaces that keep them on one line. */
const inOneLine = (number: string) => number.replaceAll(' ', '\u00a0');

describe('the Ticket leaves for what was typed', () => {
	const byEmail = [[EMAIL, 'Vos billets - Table d’hiver']];
	const byText = [['+33612345678', expect.stringMatching(/^Germinal : bonjour Alice Martin.*\/tickets\/[0-9a-f]+$/s)]];
	const toAlice = `Le billet de Alice Martin est envoyé par email à ${EMAIL}`;
	const mobile = inOneLine('+33 6 12 34 56 78');

	it.each([
		['an email and a mobile, the box ticked', { email: EMAIL, phone: MOBILE, alsoByText: 'on' }, 'both', byEmail, byText, `${toAlice} et par SMS au ${mobile}.`],
		['an email and a mobile, the box unticked', { email: EMAIL, phone: MOBILE }, 'email', byEmail, [], `${toAlice}.`],
		['an email and a landline', { email: EMAIL, phone: LANDLINE, alsoByText: 'on' }, 'email', byEmail, [], `${toAlice}.`],
		['an email alone', { email: EMAIL }, 'email', byEmail, [], `${toAlice}.`],
		['a mobile alone', { phone: MOBILE }, 'sms', [], byText, `Le billet de Alice Martin est envoyé par SMS au ${mobile}.`],
	])('%s', async (_what, typed, preference, sentByEmail, sentByText, message) => {
		expect(await invite(typed)).toMatchObject({ success: true, message, warning: undefined });

		expect(emails()).toEqual(sentByEmail);
		expect(texts()).toEqual(sentByText);
		expect(await booked()).toMatchObject([
			{
				guestName: 'Alice Martin',
				guestEmail: 'email' in typed ? EMAIL : null,
				guestPhone: 'phone' in typed ? typed.phone : null,
				notificationPreference: preference,
				isComp: true,
				status: 'confirmed',
			},
		]);
	});

	it('in French, or in English when it was picked: the email, the text, and what follows', async () => {
		const both = { email: EMAIL, phone: MOBILE, alsoByText: 'on' };
		await invite({ ...both, locale: 'en' });
		await invite({ ...both, locale: undefined });

		expect(emails().map(([, subject]) => subject)).toEqual(['Your Tickets - Winter table', 'Vos billets - Table d’hiver']);
		expect(texts().map(([, body]) => body)).toEqual([
			expect.stringMatching(/^Germinal: hello Alice Martin/),
			expect.stringMatching(/^Germinal : bonjour Alice Martin/),
		]);
		expect((await booked()).map(({ locale }) => locale).sort()).toEqual(['en', 'fr']);
	});

	it('and adds the seats beyond the capacity', async () => {
		await testDb.update(eventSessions).set({ availableCapacity: 1 }).where(eq(eventSessions.id, seating.id));
		expect(await invite({ email: EMAIL, quantity: '3' })).toMatchObject({ message: `${toAlice}. 2 places au-delà de la capacité.` });
	});

	describe('when a message does not leave, the invitation stands and the answer says so', () => {
		it('the text, next to an email', async () => {
			sendText.mockRejectedValueOnce(new Error('21408: country not opened'));
			expect(await invite({ email: EMAIL, phone: MOBILE, alsoByText: 'on' })).toMatchObject({
				success: true,
				warning: 'Le SMS n’est pas parti',
				message: `${toAlice} seulement.`,
			});
			expect(emails()).toEqual(byEmail);
		});

		it('the email, next to a text', async () => {
			queueEmail.mockRejectedValueOnce(new Error('the queue is closed'));
			expect(await invite({ email: EMAIL, phone: MOBILE, alsoByText: 'on' })).toMatchObject({
				success: true,
				warning: 'L’email n’est pas parti',
				message: `Le billet de Alice Martin est envoyé par SMS au ${mobile} seulement.`,
			});
			expect(texts()).toEqual(byText);
		});

		it('the only one', async () => {
			sendText.mockRejectedValueOnce(new Error('21408: country not opened'));
			expect(await invite({ phone: MOBILE })).toMatchObject({
				success: true,
				warning: 'Le billet n’est pas parti',
				message: 'L’invitation de Alice Martin est créée. Renvoyez-lui son billet avec « Renvoyer le billet ».',
			});
			expect(await booked()).toMatchObject([{ status: 'confirmed' }]);
		});
	});
});

it('a Ticket that could not leave by text at all is not one that did', async () => {
	// Booked on the site with a landline: « both » is stored all the same.
	await invite({ email: EMAIL, phone: LANDLINE });
	const [booking] = await booked();
	const [event] = await testDb.select().from(events);
	const { sendTicketNotifications } = await import('../../src/lib/server/services/ticket-notifications');

	expect(await sendTicketNotifications({ ...booking, notificationPreference: 'both', eventSession: { ...seating, event } })).toEqual({ email: true });
	expect(texts()).toEqual([]);
});

describe('where texts are off', () => {
	beforeEach(() => {
		env.TWILIO_PHONE_NUMBER = '';
	});

	it('the email leaves alone, and no text is promised or expected', async () => {
		expect(await invite({ email: EMAIL, phone: MOBILE, alsoByText: 'on' })).toMatchObject({
			message: `Le billet de Alice Martin est envoyé par email à ${EMAIL}.`,
			warning: undefined,
		});
		expect(await booked()).toMatchObject([{ guestPhone: MOBILE, notificationPreference: 'email' }]);
	});

	it('a mobile is not enough', async () => {
		expect(await invite({ phone: MOBILE })).toMatchObject({ status: 400, data: { error: 'Il faut un email valide pour envoyer le billet.' } });
		expect(await booked()).toEqual([]);
	});
});

describe('an invitation is refused, with the reason in French', () => {
	afterEach(async () => {
		expect(await booked()).toEqual([]);
		expect([...emails(), ...texts()]).toEqual([]);
	});

	const nowhere = 'Il faut un email ou un mobile valide pour envoyer le billet.';
	it.each([
		['with nowhere to send the Ticket', {}, nowhere],
		['with a landline alone', { phone: LANDLINE }, nowhere],
		['with an address that is not one, even next to a mobile', { email: 'alice', phone: MOBILE }, nowhere],
		['without a name', { firstName: ' ', lastName: '', email: EMAIL }, 'Il faut le prénom ou le nom de l’invité.'],
		['without a Seating', { sessionId: '', email: EMAIL }, 'Choisissez une séance.'],
	])('%s', async (_what, typed, error) => {
		expect(await invite(typed)).toMatchObject({ status: 400, data: { error } });
	});

	it('for a Seating that has started, is withdrawn, or is gone since the page was opened', async () => {
		const change = (values: Partial<Seating>) => testDb.update(eventSessions).set(values).where(eq(eventSessions.id, seating.id));
		const refused = async () => ((await invite({ email: EMAIL })) as { data: { error: string } }).data.error;

		await change({ published: false });
		expect(await refused()).toBe('Cette séance n’est plus publiée.');
		await change({ published: true, startTime: new Date('2027-01-08T09:59:00Z') });
		expect(await refused()).toBe('Cette séance a déjà commencé.');
		// Neither has taken a seat.
		expect(await testDb.select().from(eventSessions)).toMatchObject([{ availableCapacity: 10 }]);

		await testDb.delete(eventSessions);
		expect(await refused()).toBe('Cette séance n’existe plus.');
	});
});

describe('the list of Seatings', () => {
	async function load() {
		const page = await import('../../src/routes/(admin)/admin/reservations/new/+page.server');
		return (await page.load({ locals } as never)) as { sessions: { label: string }[]; textMessages: boolean };
	}

	it('gives the date first, on the clock of the Event, then the meal and the places left', async () => {
		await addSeating('2028-01-22T19:30', { availableCapacity: 2 });
		await addSeating('2027-01-23T12:00', { availableCapacity: 1 });
		await addSeating('2027-01-23T19:00', { availableCapacity: 0, titleFr: 'Second service' });
		await addSeating('2027-01-24T19:00', { availableCapacity: null, totalCapacity: null, titleEn: 'Chef’s table' });
		await addSeating('2027-01-25T19:00', { published: false });
		await addSeating('2027-01-05T19:00');

		expect((await load()).sessions.map(({ label }) => label)).toEqual([
			'ven. 22 janv., 19 h 30 (heure de Tokyo) — Table d’hiver, dîner · 10 places',
			'sam. 23 janv., 12 h 00 (heure de Tokyo) — Table d’hiver, déjeuner · 1 place',
			'sam. 23 janv., 19 h 00 (heure de Tokyo) — Table d’hiver, Second service · complet',
			'dim. 24 janv., 19 h 00 (heure de Tokyo) — Table d’hiver, Chef’s table · sans limite',
			'sam. 22 janv. 2028, 19 h 30 (heure de Tokyo) — Table d’hiver, dîner · 2 places',
		]);
	});

	it('comes with whether texts are on', async () => {
		expect((await load()).textMessages).toBe(true);
		env.TWILIO_PHONE_NUMBER = '';
		expect((await load()).textMessages).toBe(false);
	});
});

describe('the allergy of an invitation', () => {
	const ALLERGY = 'Allergie aux arachides';

	it('is kept with its consent', async () => {
		expect(await invite({ email: EMAIL, dietary: ` ${ALLERGY} `, dietaryConsent: 'on' })).toMatchObject({ success: true });
		expect(await booked()).toMatchObject([{ dietaryRequirements: ALLERGY, dietaryConsentAt: expect.any(Date) }]);
	});

	it('is refused without the box ticked, and nothing is made', async () => {
		expect(await invite({ email: EMAIL, dietary: ALLERGY })).toMatchObject({
			status: 400,
			data: { field: 'dietaryConsent' },
		});
		expect(await booked()).toEqual([]);
	});

	it('left empty, asks for no tick and keeps none', async () => {
		await invite({ email: EMAIL, dietary: '  ', dietaryConsent: 'on' });
		expect(await booked()).toMatchObject([{ dietaryRequirements: null, dietaryConsentAt: null }]);
	});

	it('is not repeated by a failure of the database', async () => {
		// Postgres keeps no NUL: the insert fails, with the whole row in what it says.
		const answer = await invite({ email: EMAIL, dietary: `${ALLERGY}\u0000`, dietaryConsent: 'on' });
		expect(answer).toMatchObject({ status: 400, data: { error: 'Échec de la création de l\'invitation' } });
		expect(JSON.stringify(answer)).not.toContain('arachides');
	});
});

describe('« Renvoyer le billet »', () => {
	async function sendAgain() {
		const [{ id, accessToken }] = await booked();
		vi.clearAllMocks();
		const { actions } = await import('../../src/routes/(admin)/admin/reservations/[id]/+page.server');
		return { accessToken, answer: () => actions.reminder({ params: { id }, request: new Request('http://x'), locals } as never) };
	}

	it.each([
		['fr', 'Votre billet : '],
		['en', 'Your ticket: '],
	])('sends the link of the Ticket by text to a Guest without an email (%s)', async (locale, words) => {
		await invite({ phone: MOBILE, locale });
		const { accessToken, answer } = await sendAgain();

		expect(await answer()).toMatchObject({ success: true });
		expect(emails()).toEqual([]);
		expect(texts()).toEqual([['+33612345678', expect.stringContaining(`${words}https://germinalstudio.co/tickets/${accessToken}`)]]);
	});

	it('says that nothing left, when the text was the only way', async () => {
		await invite({ phone: MOBILE });
		const { answer } = await sendAgain();
		const nothing = { status: 400, data: { error: 'Le billet n’est pas parti.' } };

		sendText.mockRejectedValueOnce(new Error('21408: country not opened'));
		expect(await answer()).toMatchObject(nothing);
		env.TWILIO_PHONE_NUMBER = '';
		expect(await answer()).toMatchObject(nothing);
	});

	it('sends the Ticket by email when there is one, and the text only says so', async () => {
		await invite({ email: EMAIL, phone: MOBILE, alsoByText: 'on' });
		const { answer } = await sendAgain();

		// The email is enough: a text that is refused changes nothing.
		sendText.mockRejectedValueOnce(new Error('21408: country not opened'));
		expect(await answer()).toMatchObject({ success: true });
		expect(emails()).toEqual([[EMAIL, 'Vos billets - Table d’hiver']]);
		expect(texts()).toEqual([['+33612345678', expect.stringMatching(/Votre billet vient de repartir par email\.$/)]]);
	});
});

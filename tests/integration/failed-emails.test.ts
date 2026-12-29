// @vitest-environment node
/**
 * « Emails non partis » of À traiter: what is in the list and in the red number, and an email sent
 * again, once, to the address shown or to a corrected one. Brevo and Twilio are played by this file.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, emailQueue, events, eventSessions, giftCards, reservations, users, waitlist } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const { brevo, text, logged } = vi.hoisted(() => ({ brevo: vi.fn(), text: vi.fn(), logged: [] as unknown[] }));

vi.mock('../../src/lib/server/services/brevo', async (original) => ({
	...(await original<typeof import('../../src/lib/server/services/brevo')>()),
	sendBrevoEmail: (_key: string, email: unknown) => brevo(email),
}));
vi.mock('../../src/lib/server/services/sms', () => ({ sendWaitlistNotificationSMS: text, isTwilioEnabled: () => false }));
vi.mock('../../src/lib/server/services/site-settings', () => ({ getCachedSiteSettings: vi.fn().mockResolvedValue(null) }));
vi.mock('../../src/lib/server/logger', async (original) => {
	const real = await original<typeof import('../../src/lib/server/logger')>();
	const keep = (...said: unknown[]) => void logged.push(said);
	const logger = { info: vi.fn(), debug: vi.fn(), warn: keep, error: keep, child: () => logger };
	return { ...real, logger, emailLogger: { ...logger } };
});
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

import { BrevoError } from '../../src/lib/server/services/brevo';
import { failedEmails } from '../../src/lib/server/services/failed-emails';
import { sendFailedEmail, settleFailedEmail } from '../../src/lib/server/services/failed-email-sending';
import { toHandleCounts } from '../../src/lib/server/services/to-handle';
import { processEmailQueue, queueEmail } from '../../src/lib/server/jobs/process-email-queue';
import type { EmailKind } from '../../src/lib/utils/email-kinds';

const TICKET_LINK = 'https://germinalstudio.co/tickets/secret-token';
const refused = () => new BrevoError('Brevo answered 400: invalid_parameter email is not valid in to', { status: 400 });
const lost = () => new BrevoError('Brevo unreachable: timeout', { cause: new DOMException('timeout', 'TimeoutError') });
const days = (n: number) => new Date(Date.now() + n * 86_400_000);

let actorId: string;
let seatingId: string;
let eventId: string;

afterAll(closeTestDatabase);

beforeEach(async () => {
	vi.resetAllMocks();
	logged.length = 0;
	brevo.mockResolvedValue('message-id');
	text.mockResolvedValue(true);
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	actorId = admin.id;
	const [event] = await testDb
		.insert(events)
		.values({ titleFr: 'Table d’hiver', titleEn: 'Winter Table', startDate: days(-10), endDate: days(60), visibility: 'public', timeZone: 'Europe/Paris' })
		.returning();
	eventId = event.id;
	const startTime = days(20);
	const endTime = new Date(startTime.getTime() + 3 * 3_600_000);
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId, serviceId, startTime, endTime, totalCapacity: 12, availableCapacity: 2, published: true, allowWaitlist: true })
		.returning();
	seatingId = seating.id;
});

async function book(values: Partial<typeof reservations.$inferInsert> = {}) {
	const [booking] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId,
			guestName: 'Alice Fontaine',
			guestFirstName: 'Alice',
			guestLastName: 'Fontaine',
			guestEmail: 'alice@exemple.fr',
			quantity: 2,
			totalAmount: 10000,
			depositAmount: 0,
			balanceAmount: 10000,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID(),
			expiresAt: days(1),
			...values,
		})
		.returning();
	return booking;
}

/** An email that the queue has given up, as it leaves it. */
async function failed(type: EmailKind, metadata: object | null, values: Partial<typeof emailQueue.$inferInsert> = {}) {
	const [email] = await testDb
		.insert(emailQueue)
		.values({
			type,
			recipient: 'alice@exemple.fr',
			subject: 'Vos billets',
			textBody: TICKET_LINK,
			htmlBody: `<a href="${TICKET_LINK}">Billet</a>`,
			metadata: metadata && JSON.stringify(metadata),
			status: 'failed',
			attempts: 3,
			lastError: refused().message,
			lastAttemptAt: new Date(),
			...values,
		})
		.returning();
	return email;
}

const ticket = async (values: Partial<typeof emailQueue.$inferInsert> = {}) => {
	const booking = await book();
	return { booking, email: await failed('ticket_confirmation', { reservationId: booking.id, accessToken: 'secret-token', guestName: 'Alice Fontaine' }, values) };
};
const rowOf = async (id: string) => (await testDb.select().from(emailQueue).where(eq(emailQueue.id, id)))[0];
const listed = async () => (await failedEmails()).map(({ id }) => id);
const send = (id: string, more: Partial<Parameters<typeof sendFailedEmail>[0]> = {}) =>
	sendFailedEmail({ id, version: 3, shown: 'alice@exemple.fr', actorId, ...more });
const writtenTo = () => brevo.mock.calls.map(([email]) => email.to[0].email);
const journal = () => testDb.select().from(auditLog);

describe('the list, and the red number', () => {
	it('says to whom, about what, why, and counts in the red number', async () => {
		const { email, booking } = await ticket();
		const [row] = await failedEmails();
		expect(row).toMatchObject({
			id: email.id,
			name: 'Billet',
			to: 'alice@exemple.fr',
			why: 'L’adresse n’est pas valide.',
			mayHaveLeft: false,
			blocked: null,
			correction: 'reservation',
			opensTicket: true,
			open: { href: `/admin/reservations/${booking.id}`, label: 'Ouvrir la réservation' },
		});
		expect(row.about).toMatch(/^Table d’hiver · .+ · Alice Fontaine$/);
		expect(JSON.stringify(row)).not.toContain('secret-token');
		expect(await toHandleCounts()).toMatchObject({ total: 1, emails: 1 });
	});

	it('keeps only what was given up: not what is sent, on its way or about to be tried again', async () => {
		const booking = await book();
		for (const status of ['sent', 'pending', 'settled']) await failed('thank_you', { reservationId: booking.id }, { status });
		await failed('dispute_alert', null, { status: 'sending' });
		expect(await listed()).toEqual([]);
		expect(await toHandleCounts()).toMatchObject({ total: 0, emails: 0 });
	});

	it('shows a sending that was cut, as one that may have arrived', async () => {
		const { email } = await ticket({ status: 'sending', lastAttemptAt: new Date(Date.now() - 5 * 60_000) });
		expect(await failedEmails()).toMatchObject([{ id: email.id, mayHaveLeft: true, why: expect.stringContaining('peut-être arrivé') }]);
	});

	it('says in everyday words why, and when nobody knows', async () => {
		const booking = await book();
		const why = async (lastError: string) => {
			await testDb.delete(emailQueue);
			await failed('thank_you', { reservationId: booking.id }, { lastError });
			const [{ why, mayHaveLeft }] = await failedEmails();
			return { why, mayHaveLeft };
		};
		expect(await why('Brevo unreachable: fetch failed (ECONNREFUSED)')).toEqual({ why: 'Le service d’envoi n’était pas joignable.', mayHaveLeft: false });
		expect(await why('Brevo unreachable: The operation was aborted due to timeout')).toMatchObject({ mayHaveLeft: true });
		expect(await why('Brevo answered 504:')).toMatchObject({ mayHaveLeft: true });
		expect((await why('Brevo answered 401: unauthorized')).why).toContain('refuse l’accès');
		expect((await why('Brevo answered 402: not_enough_credits')).why).toContain('crédit');
	});

	it('forgets an email once a later one says the same', async () => {
		const { booking, email } = await ticket({ createdAt: new Date(Date.now() - 60_000) });
		await failed('reservation_refunded', { reservationId: booking.id }, { status: 'sent' });
		expect(await listed()).toEqual([email.id]);
		// The Ticket sent from the page of the Reservation.
		await failed('ticket_confirmation', { reservationId: booking.id }, { status: 'sent' });
		expect(await listed()).toEqual([]);
	});
});

describe('« Renvoyer »', () => {
	it('sends the same email, once, to the address shown, and it leaves the list', async () => {
		const { email, booking } = await ticket();
		expect(await send(email.id)).toEqual({ ok: true, message: 'Billet : email envoyé à alice@exemple.fr' });
		expect(brevo.mock.calls).toMatchObject([[{ to: [{ email: 'alice@exemple.fr' }], subject: 'Vos billets', textContent: TICKET_LINK }]]);
		expect(await rowOf(email.id)).toMatchObject({ status: 'sent', sentAt: expect.any(Date), lastError: null });
		expect(await listed()).toEqual([]);
		const [line] = await journal();
		expect(line).toMatchObject({ action: 'email.sent_again', entityId: email.id, metadata: { kind: 'ticket_confirmation', reservationId: booking.id, corrected: false } });
		expect(JSON.stringify([line, logged])).not.toMatch(/alice|secret-token/i);
	});

	it('writes once for two Admins at the same time, and nothing for a second click', async () => {
		const { email } = await ticket();
		const outcomes = await Promise.all([send(email.id), send(email.id)]);
		expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
		expect(await send(email.id)).toMatchObject({ ok: false });
		expect(brevo).toHaveBeenCalledTimes(1);
	});

	it('stays in the list when it is refused again, and a page that has not seen it sends nothing', async () => {
		const { email } = await ticket();
		brevo.mockRejectedValueOnce(refused());
		expect(await send(email.id)).toEqual({ ok: false, error: 'L’email n’est pas parti à alice@exemple.fr. L’adresse n’est pas valide.' });
		expect(await failedEmails()).toMatchObject([{ id: email.id, version: 4, mayHaveLeft: false }]);
		expect(await send(email.id)).toMatchObject({ ok: false, error: expect.stringContaining('Rien n’a été envoyé') });
		expect(brevo).toHaveBeenCalledTimes(1);
		expect(await journal()).toEqual([]);
	});

	it('says that it may have left when no answer came, and leaves the choice to the Admin', async () => {
		const { email } = await ticket();
		brevo.mockRejectedValueOnce(lost());
		expect(await send(email.id)).toMatchObject({ ok: false, unknown: true, error: expect.stringContaining('peut-être parti à alice@exemple.fr') });
		expect(await failedEmails()).toMatchObject([{ id: email.id, version: 4, mayHaveLeft: true, blocked: null }]);
		expect(await send(email.id, { version: 4 })).toMatchObject({ ok: true });
	});

	it('follows the address corrected on the Reservation, and never writes to the one before', async () => {
		const { email, booking } = await ticket();
		await testDb.update(reservations).set({ guestEmail: 'alice.fontaine@exemple.fr' }).where(eq(reservations.id, booking.id));
		// The page still shows the old one.
		expect(await send(email.id)).toMatchObject({ ok: false, error: expect.stringContaining('L’adresse a changé') });
		expect(brevo).not.toHaveBeenCalled();
		expect(await failedEmails()).toMatchObject([{ to: 'alice.fontaine@exemple.fr' }]);
		await send(email.id, { shown: 'alice.fontaine@exemple.fr' });
		expect(writtenTo()).toEqual(['alice.fontaine@exemple.fr']);
	});

	const nothingLeaves = async (id: string) => {
		expect(await send(id)).toMatchObject({ ok: false });
		expect(await send(id, { corrected: { address: 'bob@exemple.fr', onReservation: false } })).toMatchObject({ ok: false });
		expect(brevo).not.toHaveBeenCalled();
	};

	it('does not send the Ticket of a Reservation that was moved since', async () => {
		const { email, booking } = await ticket();
		await testDb.update(reservations).set({ lastMovedAt: days(1) }).where(eq(reservations.id, booking.id));
		expect(await failedEmails()).toMatchObject([{ blocked: expect.stringContaining('déplacée'), correction: null }]);
		await nothingLeaves(email.id);
	});

	it.each([
		['of a cancelled Reservation', () => testDb.update(reservations).set({ status: 'cancelled' })],
		['of an erased client', () => testDb.update(reservations).set({ guestEmail: 'anonymised@invalid', guestName: 'Anonymised' })],
		['for a meal that is over', () => testDb.update(eventSessions).set({ startTime: days(-1), endTime: days(-0.9) })],
	])('forgets by itself the Ticket %s', async (_, change) => {
		const { email } = await ticket();
		await change();
		expect(await failedEmails()).toEqual([]);
		expect(await toHandleCounts()).toMatchObject({ total: 0, emails: 0 });
		await nothingLeaves(email.id);
	});

	it('keeps what is still to be known of a cancelled Reservation', async () => {
		const booking = await book({ status: 'cancelled' });
		const email = await failed('reservation_cancelled', { reservationId: booking.id });
		await testDb.update(eventSessions).set({ startTime: days(-1), endTime: days(-0.9) });
		expect(await failedEmails()).toMatchObject([{ id: email.id, blocked: null }]);
	});

	it('does not send « demain » the day after', async () => {
		const booking = await book();
		const reminder = (createdAt: Date) => failed('event_reminder', { reservationId: booking.id, daysUntil: '1' }, { createdAt });
		await reminder(days(-1));
		expect(await failedEmails()).toMatchObject([{ blocked: expect.stringContaining('compte les jours') }]);
		await testDb.delete(emailQueue);
		await reminder(new Date());
		expect(await failedEmails()).toMatchObject([{ blocked: null }]);
	});

	it('keeps an email whose Reservation is gone, but for the Ticket, which opens nothing', async () => {
		const gone = crypto.randomUUID();
		const dead = await failed('ticket_confirmation', { reservationId: gone, guestName: 'Alice Fontaine' });
		const cancelled = await failed('reservation_cancelled', { reservationId: gone, guestName: 'Alice Fontaine' });
		expect(await failedEmails()).toMatchObject([{ id: cancelled.id, about: 'Alice Fontaine', correction: 'nothing', open: null }]);
		await nothingLeaves(dead.id);
		expect(await send(cancelled.id)).toMatchObject({ ok: true });
	});
});

describe('« Corriger l’adresse et renvoyer »', () => {
	const corrected = (address: string, onReservation = false) => ({ corrected: { address, onReservation } });

	it('writes to the new address, and leaves the Reservation as it is unless asked', async () => {
		const { email, booking } = await ticket();
		expect(await send(email.id, corrected(' Alice.F@Exemple.fr '))).toMatchObject({ ok: true });
		expect(writtenTo()).toEqual(['alice.f@exemple.fr']);
		const [kept] = await testDb.select().from(reservations).where(eq(reservations.id, booking.id));
		expect(kept.guestEmail).toBe('alice@exemple.fr');
		expect(await rowOf(email.id)).toMatchObject({ status: 'sent', recipient: 'alice.f@exemple.fr' });
	});

	it('corrects the Reservation when asked, with a line of the Journal that holds no address', async () => {
		const { email, booking } = await ticket();
		expect(await send(email.id, corrected('alice.f@exemple.fr', true))).toMatchObject({ ok: true });
		const [now] = await testDb.select().from(reservations).where(eq(reservations.id, booking.id));
		expect(now).toMatchObject({ guestEmail: 'alice.f@exemple.fr', guestName: 'Alice Fontaine', quantity: 2 });
		const lines = await journal();
		expect(lines.map(({ action }) => action).sort()).toEqual(['email.sent_again', 'reservation.details_corrected']);
		expect(JSON.stringify([lines, logged])).not.toMatch(/exemple\.fr/);
	});

	it('refuses an address that is none, before anything is written', async () => {
		const { email } = await ticket();
		expect(await send(email.id, corrected('alice@', true))).toMatchObject({ ok: false, field: 'address' });
		expect(brevo).not.toHaveBeenCalled();
		// The same page can try again.
		expect(await send(email.id, corrected('alice.f@exemple.fr'))).toMatchObject({ ok: true });
	});

	it('keeps the address that was chosen when it does not leave', async () => {
		const { email } = await ticket();
		brevo.mockRejectedValueOnce(lost());
		await send(email.id, corrected('alice.f@exemple.fr'));
		expect(await failedEmails()).toMatchObject([{ to: 'alice.f@exemple.fr', mayHaveLeft: true }]);
	});
});

describe('what is never sent from here, or not to another address', () => {
	it('sends the password links to Équipe, and forgets the refusal once a new link is on its way', async () => {
		for (const type of ['staff_invite', 'admin_invite', 'staff_password_reset', 'admin_password_reset'] as const) {
			await testDb.delete(emailQueue);
			const email = await failed(type, { email: 'nina@exemple.fr' }, { recipient: 'nina@exemple.fr', createdAt: new Date(Date.now() - 60_000) });
			expect(await failedEmails()).toMatchObject([{ blocked: 'Renvoyez l’invitation depuis Équipe', correction: null, open: { label: 'Ouvrir Équipe' } }]);
			expect(await send(email.id, { shown: 'nina@exemple.fr' })).toMatchObject({ ok: false });
			expect(await send(email.id, { corrected: { address: 'bob@exemple.fr', onReservation: false } })).toMatchObject({ ok: false });
		}
		expect(brevo).not.toHaveBeenCalled();
	});

	it('lets Équipe send again an invitation that Brevo refused', async () => {
		const { createAccount, listAccounts, sendNewLink } = await import('../../src/lib/server/services/team-accounts');
		const address = `nina-${crypto.randomUUID()}@exemple.fr`;
		await createAccount('staff', actorId, { firstName: 'Nina', lastName: 'Roux', email: address, phone: '' } as never);
		await testDb.update(emailQueue).set({ attempts: 2, lastAttemptAt: null });
		brevo.mockRejectedValueOnce(refused());
		await processEmailQueue();
		expect(await failedEmails()).toMatchObject([{ kind: 'staff_invite', to: address }]);

		const account = (await listAccounts('staff')).find(({ email }) => email === address)!;
		expect(account.invitation).toBe('waiting');
		await sendNewLink('staff', actorId, account.id);
		await processEmailQueue();
		expect(await failedEmails()).toEqual([]);
		const links = brevo.mock.calls.map(([email]) => email.textContent.match(/reset-password\/(\S+)/)?.[1]);
		expect(links).toHaveLength(2);
		// The link that was refused is closed.
		expect(links[0]).not.toBe(links[1]);
	});

	it('sends a gift card to its own address only, and opens its page for another', async () => {
		const [card] = await testDb
			.insert(giftCards)
			.values({ code: 'GERMABCDEFGH', initialAmount: 13000, balance: 13000, origin: 'online', recipientEmail: 'zoe@exemple.fr', buyerEmail: 'marc@exemple.fr', expiresAt: days(300) })
			.returning();
		const email = await failed('gift_card', { code: 'GERM-ABCD-EFGH', amount: 13000 }, { recipient: 'zoe@exemple.fr' });
		const receipt = await failed('gift_card_receipt', { amount: 13000, delivery: 'recipient' }, { recipient: 'marc@exemple.fr' });
		const open = { href: `/admin/cartes-cadeaux/${card.id}`, label: 'Ouvrir la carte' };
		const rows = await failedEmails();
		expect(rows).toHaveLength(2);
		for (const row of rows) expect(row).toMatchObject({ blocked: null, correction: null, open });
		expect(JSON.stringify(rows)).not.toContain('ABCD');
		expect(await send(email.id, { shown: 'zoe@exemple.fr', corrected: { address: 'bob@exemple.fr', onReservation: false } })).toMatchObject({ ok: false });
		expect(await send(receipt.id, { shown: 'marc@exemple.fr' })).toMatchObject({ ok: true });

		await testDb.update(giftCards).set({ recipientEmail: 'zoe.b@exemple.fr' }).where(eq(giftCards.id, card.id));
		expect(await send(email.id, { shown: 'zoe@exemple.fr' })).toMatchObject({ ok: false, error: expect.stringContaining('pas celle de la carte') });
		await testDb.update(giftCards).set({ recipientEmail: 'zoe@exemple.fr', expiresAt: days(-2) });
		expect(await send(email.id, { shown: 'zoe@exemple.fr' })).toMatchObject({ ok: false, error: expect.stringContaining('Prolongez-la') });
		expect(writtenTo()).toEqual(['marc@exemple.fr']);
		await testDb.update(giftCards).set({ status: 'cancelled' });
		expect(await listed()).toEqual([]);
	});
});

describe('an email of the Waitlist', () => {
	async function waits(values: Partial<typeof waitlist.$inferInsert> = {}) {
		const [entry] = await testDb
			.insert(waitlist)
			.values({ eventSessionId: seatingId, name: 'Alice', email: 'alice@exemple.fr', quantity: 1, expiresAt: days(5), ...values })
			.returning();
		return { entry, email: await failed('contact_notification', { waitlistEntryId: entry.id }, { createdAt: new Date(Date.now() - 60_000) }) };
	}
	const entryNow = async (id: string) => (await testDb.select().from(waitlist).where(eq(waitlist.id, id)))[0];

	it('takes the person first: two Admins write once, and what leaves is true now', async () => {
		const { entry, email } = await waits();
		expect(await failedEmails()).toMatchObject([{ name: 'Liste d’attente', correction: 'waitlist' }]);
		const outcomes = await Promise.all([send(email.id), send(email.id)]);
		expect(outcomes.filter(({ ok }) => ok)).toEqual([{ ok: true, message: '1 personne prévenue' }]);
		expect(brevo).toHaveBeenCalledTimes(1);
		expect(brevo.mock.calls[0][0].textContent).toContain('Table d’hiver');
		expect(await entryNow(entry.id)).toMatchObject({ notified: true, notifiedAt: expect.any(Date) });
		expect(await listed()).toEqual([]);
	});

	it('is not in the list once the person was told, and never offered while their message may have arrived', async () => {
		const { entry, email } = await waits({ notified: true });
		expect(await failedEmails()).toMatchObject([{ mayHaveLeft: true, blocked: expect.stringContaining('deuxième fois'), correction: null }]);
		expect(await send(email.id)).toMatchObject({ ok: false });
		await testDb.update(waitlist).set({ notifiedAt: new Date() }).where(eq(waitlist.id, entry.id));
		expect(await listed()).toEqual([]);
		expect(brevo).not.toHaveBeenCalled();
	});

	it('is not in the list once the person has left the line, or the meal is over', async () => {
		const { entry } = await waits();
		const [seating] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, seatingId));
		await testDb.update(eventSessions).set({ startTime: days(-1), endTime: days(-0.9) });
		expect(await listed()).toEqual([]);
		await testDb.update(eventSessions).set({ startTime: seating.startTime, endTime: seating.endTime });
		expect(await listed()).toHaveLength(1);
		await testDb.delete(waitlist).where(eq(waitlist.id, entry.id));
		expect(await listed()).toEqual([]);
	});

	it('writes to nobody without a free place, and the email stays in the list', async () => {
		const { entry, email } = await waits();
		await testDb.update(eventSessions).set({ availableCapacity: 0 }).where(eq(eventSessions.id, seatingId));
		expect(await send(email.id)).toMatchObject({ ok: false, error: expect.stringContaining('places libres') });
		expect(await failedEmails()).toMatchObject([{ id: email.id, version: 3 }]);
		expect((await entryNow(entry.id)).notified).toBe(false);
		expect(brevo).not.toHaveBeenCalled();
	});

	it('puts the person back in the line when it is refused again, and never writes again after a lost answer', async () => {
		const { entry, email } = await waits();
		brevo.mockRejectedValueOnce(refused());
		expect(await send(email.id)).toMatchObject({ ok: false, error: expect.stringContaining('attend toujours') });
		expect((await entryNow(entry.id)).notified).toBe(false);
		const [again] = await failedEmails();
		expect(await listed()).toEqual([again.id]);

		brevo.mockRejectedValueOnce(lost());
		expect(await send(again.id, { version: again.version })).toMatchObject({ ok: false, unknown: true });
		const [last] = await failedEmails();
		expect(last).toMatchObject({ mayHaveLeft: true, correction: null });
		expect(await send(last.id, { version: last.version })).toMatchObject({ ok: false });
		expect(brevo).toHaveBeenCalledTimes(2);
	});

	it('corrects the address of the person, but not to one that waits already', async () => {
		const { entry, email } = await waits();
		await testDb.insert(waitlist).values({ eventSessionId: seatingId, name: 'Bruno', email: 'bruno@exemple.fr', quantity: 1, expiresAt: days(5) });
		const to = (address: string) => send(email.id, { corrected: { address, onReservation: false } });
		expect(await to('bruno@exemple.fr')).toMatchObject({ ok: false, field: 'address' });
		expect(await to('alice.f@exemple.fr')).toMatchObject({ ok: true });
		expect(writtenTo()).toEqual(['alice.f@exemple.fr']);
		expect((await entryNow(entry.id)).email).toBe('alice.f@exemple.fr');
	});
});

describe('« C’est réglé »', () => {
	it('takes the email out for good, with one line of the Journal and no address in it', async () => {
		const { email } = await ticket();
		const settle = () => settleFailedEmail({ id: email.id, version: 3, actorId });
		const outcomes = await Promise.all([settle(), settle()]);
		expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
		expect(await listed()).toEqual([]);
		expect(await send(email.id)).toMatchObject({ ok: false });
		await processEmailQueue();
		expect(brevo).not.toHaveBeenCalled();
		const lines = await journal();
		expect(lines).toMatchObject([{ action: 'email.settled', metadata: { kind: 'ticket_confirmation' } }]);
		expect(JSON.stringify(lines)).not.toMatch(/alice/i);
	});
});

it('counts an email that the queue has just given up', async () => {
	const booking = await book();
	brevo.mockRejectedValue(refused());
	await queueEmail({ type: 'thank_you', recipient: 'alice@exemple.fr', subject: 'Merci', textBody: 'Merci', htmlBody: 'Merci', metadata: { reservationId: booking.id } });
	await processEmailQueue();
	expect(await toHandleCounts()).toMatchObject({ emails: 0 });
	await testDb.update(emailQueue).set({ attempts: 2, lastAttemptAt: null });
	await processEmailQueue();
	expect(await toHandleCounts()).toMatchObject({ emails: 1 });
});

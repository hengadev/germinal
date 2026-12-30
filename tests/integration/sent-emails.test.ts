// @vitest-environment node
/**
 * « Emails envoyés »: what the page is given of each email, the body that is read alone, and what
 * can be deleted.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, emailQueue, events, eventSessions, reservations, users, waitlist } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();
const { logged } = vi.hoisted(() => ({ logged: [] as unknown[] }));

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

import { GET } from '../../src/routes/api/admin/emails/[id]/+server';
import { load } from '../../src/routes/(admin)/admin/emails/+page.server';
import { deleteEmail, deleteOldEmails, sentEmails } from '../../src/lib/server/services/sent-emails';
import type { EmailKind } from '../../src/lib/utils/email-kinds';

const LINK = 'https://germinalstudio.co/tickets/secret-token';
const days = (n: number) => new Date(Date.now() + n * 86_400_000);
const ALL = { state: '', kind: '' } as const;

let admin: typeof users.$inferSelect;
let seatingId: string;

afterAll(closeTestDatabase);

beforeEach(async () => {
	logged.length = 0;
	await setupTestDatabase();
	[admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	const [event] = await testDb
		.insert(events)
		.values({ titleFr: 'Table d’hiver', titleEn: 'Winter Table', startDate: days(-10), endDate: days(60), visibility: 'public', timeZone: 'Europe/Paris' })
		.returning();
	const startTime = days(20);
	const endTime = new Date(startTime.getTime() + 3 * 3_600_000);
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime, endTime, totalCapacity: 12, availableCapacity: 2, published: true, allowWaitlist: true })
		.returning();
	seatingId = seating.id;
});

async function book(values: Partial<typeof reservations.$inferInsert> = {}) {
	const [booking] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId, guestName: 'Alice Fontaine', guestEmail: 'alice@exemple.fr', quantity: 2, totalAmount: 10000, depositAmount: 0,
			balanceAmount: 10000, currency: 'EUR', status: 'confirmed', accessToken: crypto.randomUUID(), expiresAt: days(1), ...values,
		})
		.returning();
	return booking;
}

async function queued(type: EmailKind, metadata: object | null, values: Partial<typeof emailQueue.$inferInsert> = {}) {
	const [email] = await testDb
		.insert(emailQueue)
		.values({
			type, recipient: 'alice@exemple.fr', subject: 'Vos billets', textBody: LINK, htmlBody: `<a href="${LINK}">Billet</a>`,
			metadata: metadata && JSON.stringify(metadata), status: 'sent', sentAt: new Date(), lastAttemptAt: new Date(), ...values,
		})
		.returning();
	return email;
}
const one = async (id: string) => (await sentEmails(ALL)).emails.find((email) => email.id === id)!;
const there = async (id: string) => (await testDb.select().from(emailQueue).where(eq(emailQueue.id, id))).length === 1;
const REFUSED = { status: 'failed', sentAt: null, attempts: 3, lastError: 'Brevo answered 400: invalid_parameter email is not valid in to' };

describe('the list', () => {
	it('gives the browser neither the body, nor the token of a Ticket, nor the code of a gift card', async () => {
		const booking = await book();
		await queued('ticket_confirmation', { reservationId: booking.id, accessToken: 'secret-token' }, REFUSED);
		await queued('gift_card', { code: 'GERM-SECRET-CODE', amount: 5000 });
		const url = new URL('http://localhost/admin/emails?status=nothing&type=ghost');
		const data = await load({ url, locals: { user: admin } } as never);
		expect(data).toMatchObject({ total: 2, filters: { status: '', type: '' } });
		expect(JSON.stringify(data)).not.toMatch(/secret/i);
	});

	it('leads to the Reservation while there is one', async () => {
		const booking = await book();
		const sent = await queued('ticket_confirmation', { reservationId: booking.id });
		const orphan = await queued('thank_you', { reservationId: crypto.randomUUID() });
		expect((await one(sent.id)).reservation).toBe(`/admin/reservations/${booking.id}`);
		expect((await one(orphan.id)).reservation).toBeNull();
	});

	it('counts the tries, the one that succeeded too', async () => {
		const first = await queued('thank_you', null, { attempts: 0 });
		const third = await queued('thank_you', null, { attempts: 2, lastError: 'Brevo answered 503' });
		const byHand = await queued('thank_you', null, { attempts: 4, lastError: null });
		expect([(await one(first.id)).tries, (await one(third.id)).tries, (await one(byHand.id)).tries]).toEqual([1, 3, 4]);
	});

	it('offers to send again what À traiter does, and nothing of an email that is of no more use', async () => {
		const useful = await queued('ticket_confirmation', { reservationId: (await book()).id }, REFUSED);
		const useless = await queued('ticket_confirmation', { reservationId: (await book({ status: 'cancelled' })).id }, REFUSED);
		expect(await one(useful.id)).toMatchObject({ state: 'failed', why: expect.any(String), again: { version: 3, correction: 'reservation' } });
		expect(await one(useless.id)).toMatchObject({ state: 'failed', again: null });
	});

	it('says that a sending which was cut may have arrived', async () => {
		const cut = await queued('thank_you', { reservationId: (await book()).id }, { status: 'sending', sentAt: null, attempts: 4, lastAttemptAt: days(-1) });
		const now = await queued('thank_you', null, { status: 'sending', sentAt: null, attempts: 4 });
		expect(await one(cut.id)).toMatchObject({ state: 'failed', mayHaveLeft: true });
		expect(await one(now.id)).toMatchObject({ state: 'sending', mayHaveLeft: false, again: null });
		// Each filter finds what shows its state.
		const found = async (state: 'failed' | 'sending') => (await sentEmails({ state, kind: '' })).emails.map(({ id }) => id);
		expect([await found('failed'), await found('sending')]).toEqual([[cut.id], [now.id]]);
	});

	it('filters by state and by kind', async () => {
		const failed = await queued('thank_you', null, REFUSED);
		await queued('thank_you', null);
		await queued('newsletter_confirmation', null, REFUSED);
		const { emails, total } = await sentEmails({ state: 'failed', kind: 'thank_you' });
		expect([emails.map(({ id }) => id), total]).toEqual([[failed.id], 1]);
	});
});

describe('the body', () => {
	const read = (id: string, user: object | null) => GET({ params: { id }, locals: { user } } as never) as Promise<Response>;

	it('is given whole to an Admin, and kept by no browser', async () => {
		const htmlBody = `<p>${'a'.repeat(60_000)}</p><a href="${LINK}">Billet</a>`;
		const email = await queued('ticket_confirmation', null, { htmlBody });
		const answer = await read(email.id, admin);
		expect(answer.headers.get('cache-control')).toBe('no-store');
		expect(await answer.json()).toEqual({ html: htmlBody, text: LINK });
	});

	it('is given to nobody else, and is not found once it is gone', async () => {
		const email = await queued('ticket_confirmation', null);
		await expect((async () => read(email.id, null))()).rejects.toMatchObject({ status: 401 });
		await expect((async () => read(email.id, { ...admin, role: 'staff' }))()).rejects.toMatchObject({ status: 403 });
		for (const id of [crypto.randomUUID(), 'nothing']) await expect((async () => read(id, admin))()).rejects.toMatchObject({ status: 404 });
		expect(JSON.stringify(logged)).not.toMatch(/secret/i);
	});
});

describe('« Supprimer »', () => {
	const remove = (id: string) => deleteEmail({ id, actorId: admin.id });

	it('takes one email out, once, with a line of the Journal that names only its kind', async () => {
		const email = await queued('ticket_confirmation', { reservationId: (await book()).id });
		const outcomes = await Promise.all([remove(email.id), remove(email.id)]);
		expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
		expect(outcomes).toContainEqual({ ok: false, error: 'Cet email a déjà été supprimé.' });
		const lines = await testDb.select().from(auditLog);
		expect(lines.map(({ action, metadata }) => ({ action, metadata }))).toEqual([{ action: 'email.deleted', metadata: { kind: 'ticket_confirmation' } }]);
	});

	it('leaves the one that is being sent, not one whose sending was cut', async () => {
		const sending = await queued('thank_you', null, { status: 'sending', sentAt: null });
		const cut = await queued('thank_you', null, { status: 'sending', sentAt: null, lastAttemptAt: days(-1) });
		expect(await remove(sending.id)).toEqual({ ok: false, error: 'Cet email est en cours d’envoi. Réessayez dans deux minutes.' });
		expect(await there(sending.id)).toBe(true);
		expect(await remove(cut.id)).toEqual({ ok: true });
	});

	it('puts back in the line the person whom it would have told, unless they may have read it', async () => {
		const waiting = async (lastError: string | null) => {
			const [entry] = await testDb
				.insert(waitlist)
				.values({ eventSessionId: seatingId, name: 'Zoé', email: `${crypto.randomUUID()}@example.com`, quantity: 1, notified: true, expiresAt: days(10) })
				.returning();
			const email = await queued('contact_notification', { waitlistEntryId: entry.id }, { status: 'pending', sentAt: null, attempts: lastError ? 1 : 0, lastError });
			await remove(email.id);
			return (await testDb.select().from(waitlist).where(eq(waitlist.id, entry.id)))[0].notified;
		};
		expect(await waiting(null)).toBe(false);
		expect(await waiting('Brevo answered 400: no')).toBe(false);
		expect(await waiting('Brevo unreachable: timeout')).toBe(true);
	});

	it('counts the old ones that it takes out, sent only', async () => {
		await queued('thank_you', null, { sentAt: days(-31) });
		await queued('thank_you', null, { sentAt: days(-29) });
		await queued('thank_you', null, { ...REFUSED, createdAt: days(-40) });
		expect(await deleteOldEmails()).toBe(1);
		expect((await sentEmails(ALL)).total).toBe(2);
	});
});

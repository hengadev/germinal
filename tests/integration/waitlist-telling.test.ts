// @vitest-environment node
/**
 * An Admin writes to whoever waits for a Seating: who is told, once, and what is known of it when
 * the message is refused or its answer is lost. Brevo and Twilio are played by this file.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { emailQueue, events, eventSessions, waitlist } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const { brevo, text } = vi.hoisted(() => ({ brevo: vi.fn(), text: vi.fn() }));

vi.mock('../../src/lib/server/services/brevo', async (original) => ({
	...(await original<typeof import('../../src/lib/server/services/brevo')>()),
	sendBrevoEmail: (_key: string, email: unknown) => brevo(email),
}));
vi.mock('../../src/lib/server/services/sms', () => ({ sendWaitlistNotificationSMS: text }));
vi.mock('../../src/lib/server/services/site-settings', () => ({ getCachedSiteSettings: vi.fn().mockResolvedValue(null) }));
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
import { countWaiting, notifyWaitlist, tellNext, tellOne } from '../../src/lib/server/services/waitlist';
import { waitedAmong, waitingLines } from '../../src/lib/server/services/waitlist-lines';
import { processEmailQueue } from '../../src/lib/server/jobs/process-email-queue';

const refused = () => new BrevoError('Brevo answered 400: invalid_parameter', { status: 400 });
const lost = () => new BrevoError('Brevo unreachable: timeout', { cause: new DOMException('timeout', 'TimeoutError') });

afterAll(closeTestDatabase);

beforeEach(async () => {
	vi.resetAllMocks();
	brevo.mockResolvedValue('message-id');
	text.mockResolvedValue(true);
	await setupTestDatabase();
	await testDb.delete(emailQueue);
});

async function seat(
	free: number | null,
	{ visibility = 'public', startTime = new Date('2099-01-22T18:00:00Z'), ...seating }: Partial<typeof eventSessions.$inferInsert> & {
		visibility?: 'public' | 'draft';
	} = {}
) {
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
			visibility,
		})
		.returning();
	const endTime = new Date(startTime.getTime() + 3 * 3600_000);
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [row] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime, endTime, totalCapacity: 12, availableCapacity: free, published: true, allowWaitlist: true, ...seating })
		.returning();
	return row;
}

let asked = 0;
/** Each one asks a second after the one before. */
async function wait(seatingId: string, name: string, quantity = 1, more: Partial<typeof waitlist.$inferInsert> = {}) {
	const [entry] = await testDb
		.insert(waitlist)
		.values({
			eventSessionId: seatingId,
			name,
			email: `${name.toLowerCase()}@example.com`,
			quantity,
			expiresAt: new Date(Date.now() + 86_400_000),
			createdAt: new Date(Date.now() - 3600_000 + 1000 * asked++),
			...more,
		})
		.returning();
	return entry;
}

const stateOf = async (id: string) => {
	const [entry] = await testDb.select().from(waitlist).where(eq(waitlist.id, id));
	if (!entry.notified) return 'waits';
	return entry.notifiedAt ? 'told' : 'on its way';
};
const writtenTo = () => brevo.mock.calls.map(([email]) => email.to[0].email).sort();

describe('« Prévenir les prochains »', () => {
	it('passes a request of 2 when one place is free, and tells the next one, who asks for 1', async () => {
		const seating = await seat(1);
		const two = await wait(seating.id, 'Alice', 2);
		const one = await wait(seating.id, 'Bruno', 1);

		expect(await tellNext(seating.id, [two.id, one.id])).toEqual({ told: ['Bruno'], unknown: [], refused: [] });
		expect(writtenTo()).toEqual(['bruno@example.com']);
		expect([await stateOf(two.id), await stateOf(one.id)]).toEqual(['waits', 'told']);
		expect(await countWaiting([seating.id])).toEqual(new Map([[seating.id, 1]]));
	});

	it('writes once when two Admins ask at the same time, and nobody comes in without having been named', async () => {
		const seating = await seat(1);
		const alice = await wait(seating.id, 'Alice');
		const bruno = await wait(seating.id, 'Bruno');

		const both = await Promise.all([tellNext(seating.id, [alice.id]), tellNext(seating.id, [alice.id])]);

		expect(both).toContainEqual({ told: ['Alice'], unknown: [], refused: [] });
		expect(both).toContainEqual({ refusal: 'gone' });
		expect(writtenTo()).toEqual(['alice@example.com']);
		expect(await stateOf(bruno.id)).toBe('waits');
	});

	it.each([
		['closed', { bookingsClosedAt: new Date() }],
		['seating-unpublished', { published: false }],
		['event-not-published', { visibility: 'draft' as const }],
		['started', { startTime: new Date('2020-01-22T18:00:00Z') }],
	])('tells nobody of a Seating refused as « %s », one by one either', async (refusal, more) => {
		const seating = await seat(5, more);
		const alice = await wait(seating.id, 'Alice');

		expect(await tellNext(seating.id, [alice.id])).toEqual({ refusal });
		expect(await tellOne(alice.id, { evenFull: true })).toEqual({ refusal });
		expect(brevo).not.toHaveBeenCalled();
		expect(await stateOf(alice.id)).toBe('waits');
	});

	it('tells nobody without a free place', async () => {
		const seating = await seat(0);
		const alice = await wait(seating.id, 'Alice');
		expect(await tellNext(seating.id, [alice.id])).toEqual({ refusal: 'no-room' });
		expect(brevo).not.toHaveBeenCalled();
	});
});

describe('one person chosen', () => {
	it('is told although nothing is free only when the Admin has said so, and the message does not promise a place', async () => {
		const seating = await seat(0);
		const alice = await wait(seating.id, 'Alice');

		expect(await tellOne(alice.id)).toEqual({ refusal: 'no-room' });
		expect(brevo).not.toHaveBeenCalled();

		expect(await tellOne(alice.id, { evenFull: true })).toEqual({ told: ['Alice'], unknown: [], refused: [] });
		const [[email]] = brevo.mock.calls;
		expect(email.textContent).toContain('Complet pour le moment.');
		expect(email.textContent).not.toContain('s’est libérée');
	});

	it('is told once, whoever clicks again', async () => {
		const seating = await seat(3);
		const alice = await wait(seating.id, 'Alice');
		await Promise.all([tellOne(alice.id), tellOne(alice.id), tellNext(seating.id, [alice.id])]);
		expect(await tellOne(alice.id, { evenFull: true })).toEqual({ refusal: 'gone' });
		expect(brevo).toHaveBeenCalledOnce();
	});
});

describe('the message', () => {
	it('is in French then in English, and names the Event, the meal and the date, on the Event’s clock', async () => {
		const seating = await seat(1);
		await tellOne((await wait(seating.id, 'Alice')).id);

		const [[{ textContent, htmlContent, subject }]] = brevo.mock.calls;
		expect(subject).toContain('Table d’hiver');
		for (const body of [textContent, htmlContent] as string[]) {
			const parts = [
				'Une place s’est libérée. Elle est au premier qui réserve.',
				'Table d’hiver',
				'Dîner, jeudi 22 janvier 2099 à 19 h 00',
				'A place is free. First to book gets it.',
				'Winter Table',
				'Dinner, Thursday, 22 January 2099 at 19:00',
			].map((words) => body.indexOf(words, body.indexOf('Bonjour')));
			expect(parts).not.toContain(-1);
			expect(parts).toEqual([...parts].sort((a, b) => a - b));
			expect(body).not.toMatch(/24 h/i);
		}
	});

	it('is a text alone for who asked for a text, and an email when no text can leave', async () => {
		const seating = await seat(5);
		const alice = await wait(seating.id, 'Alice', 1, { phone: '0612345678', notificationPreference: 'sms' });
		expect(await tellOne(alice.id)).toMatchObject({ told: ['Alice'] });
		expect(text).toHaveBeenCalledOnce();
		expect(brevo).not.toHaveBeenCalled();

		text.mockResolvedValue(false);
		const bruno = await wait(seating.id, 'Bruno', 1, { phone: '0142685300', notificationPreference: 'sms' });
		expect(await tellOne(bruno.id)).toMatchObject({ told: ['Bruno'] });
		expect(writtenTo()).toEqual(['bruno@example.com']);
	});
});

describe('a message that fails', () => {
	it('leaves the person in the line when it is refused, and they can be told again', async () => {
		const seating = await seat(1);
		const alice = await wait(seating.id, 'Alice');
		brevo.mockRejectedValueOnce(refused());

		expect(await tellNext(seating.id, [alice.id])).toEqual({ told: [], unknown: [], refused: ['Alice'] });
		expect(await stateOf(alice.id)).toBe('waits');
		expect(await tellNext(seating.id, [alice.id])).toMatchObject({ told: ['Alice'] });
	});

	it('is taken as sent when its answer is lost: the person is never told twice', async () => {
		const seating = await seat(1);
		const alice = await wait(seating.id, 'Alice');
		brevo.mockRejectedValueOnce(lost());

		expect(await tellNext(seating.id, [alice.id])).toEqual({ told: [], unknown: ['Alice'], refused: [] });
		expect(await stateOf(alice.id)).toBe('on its way');
		expect(await tellOne(alice.id, { evenFull: true })).toEqual({ refusal: 'gone' });
		expect(brevo).toHaveBeenCalledOnce();
	});

	it('of the queue: told once it has left, back in the line once given up', async () => {
		const seating = await seat(2);
		const alice = await wait(seating.id, 'Alice');
		const bruno = await wait(seating.id, 'Bruno');
		await notifyWaitlist(seating.id, 2);
		expect([await stateOf(alice.id), await stateOf(bruno.id)]).toEqual(['on its way', 'on its way']);

		await testDb.update(emailQueue).set({ attempts: 2 });
		brevo.mockImplementation(async (email) => {
			if (email.to[0].email === bruno.email) throw refused();
			return 'message-id';
		});
		await processEmailQueue();

		expect([await stateOf(alice.id), await stateOf(bruno.id)]).toEqual(['told', 'waits']);
	});
});

describe('the page of the Waitlist', () => {
	it('gives the Seatings to come first, the oldest request first, and what is true of each', async () => {
		const day = 86_400_000;
		const noon = new Date(Math.ceil(Date.now() / day) * day + 12 * 3600_000);
		const past = await seat(4, { startTime: new Date(noon.getTime() - 30 * day) });
		const later = await seat(0, { startTime: new Date(noon.getTime() + 20 * day) });
		const soon = await seat(1, { startTime: new Date(noon.getTime() + 10 * day) });
		await wait(past.id, 'Paul', 1, { expiresAt: new Date(Date.now() - day) });
		await wait(later.id, 'Lise');
		const second = await wait(soon.id, 'Second', 1, { createdAt: new Date(Date.now() - 1000) });
		await wait(soon.id, 'First', 2, { createdAt: new Date(Date.now() - 5000) });
		await wait(soon.id, 'Told', 1, { notified: true, notifiedAt: new Date(), createdAt: new Date(Date.now() - 9000) });

		expect((await waitedAmong([past.id, later.id, soon.id])).map(({ id, waiting }) => [id, waiting])).toEqual([[soon.id, 2], [later.id, 1]]);

		const lines = await waitingLines();
		expect(lines.map(({ id }) => id)).toEqual([soon.id, later.id, past.id]);
		expect(lines[0]).toMatchObject({ event: 'Table d’hiver', seats: '12 places, 1 libre', waiting: 2, off: null, closed: false });
		expect(lines[0].next.map(({ id }) => id)).toEqual([second.id]);
		expect(lines[0].people.map(({ rank, name, state, hasRoom }) => [rank, name, state, hasRoom])).toEqual([
			[1, 'First', 'waits', false],
			[2, 'Second', 'waits', true],
			[null, 'Told', 'told', true],
		]);
		expect(lines[0].people[2].says).toMatch(/^Prévenue le \d+.* à \d+\sh\s\d\d$/);
		expect(lines[1]).toMatchObject({ seats: '12 places, aucune libre', waiting: 1, off: 'Aucune place libre.', next: [] });
		expect(lines[2]).toMatchObject({ waiting: 0, closed: true, off: 'Ce repas est passé ou a commencé : personne ne peut être prévenu.' });
	});
});

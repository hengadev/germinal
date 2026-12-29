// @vitest-environment node
//
// « Déplacer » on the page of a Reservation: an Admin moves a Guest to another time of the same
// meal, weeks before as well as during it. Money and the Ticket stay, the Journal keeps both
// hours, the Guest is written to in their language, and a page that is out of date moves nobody.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	auditLog,
	checkIns,
	eventDays,
	events,
	eventServices,
	eventSessions,
	reservations,
	users,
	waitlist,
} from '../../src/lib/server/db/schema';
import { staffAccess, type StaffWho } from '../../src/lib/staff/access';
import { plain } from '../../src/lib/utils/french-dates';
import { closeTestDatabase, getTestDatabase, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const { brevo } = vi.hoisted(() => ({ brevo: { on: true } }));
vi.mock('../../src/lib/server/env', () => ({
	env: { USE_MOCK_DATA: false, PUBLIC_URL: 'https://germinalstudio.co', DATABASE_URL: TEST_DATABASE_URL },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => brevo.on,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));

// The real emails, stopped where they would join the queue.
const queueEmail = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/lib/server/jobs/process-email-queue', () => ({ queueEmail }));

const ZONE = 'Europe/Paris';
const DAY = '2027-01-22';
const THREE_WEEKS_BEFORE = new Date('2027-01-01T10:00:00Z');
const DURING = new Date('2027-01-22T18:30:00Z');

let adminId: string;
let eventId: string;
/** 19 h 00 to 21 h 00, 21 h 15 to 0 h 30, both of the dinner; the lunch; the dinner of the day after. */
let early: string, late: string, lunch: string, nextDay: string;

beforeEach(async () => {
	vi.useFakeTimers({ toFake: ['Date'], now: THREE_WEEKS_BEFORE });
	queueEmail.mockReset().mockResolvedValue(undefined);
	brevo.on = true;
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	adminId = admin.id;
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Winter dinner',
			titleFr: 'Dîner d’hiver',
			startDate: new Date(`${DAY}T11:00:00Z`),
			endDate: new Date('2027-01-23T21:00:00Z'),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	eventId = event.id;
	const [day, after] = await testDb
		.insert(eventDays)
		.values([{ eventId, date: DAY }, { eventId, date: '2027-01-23' }])
		.returning();
	const service = async (dayId: string, kind: 'lunch' | 'dinner') =>
		(await testDb.insert(eventServices).values({ dayId, kind, defaultSeatingDurationMinutes: 120 }).returning())[0].id;
	const seating = async (serviceId: string, start: string, end: string, capacity: number | null) =>
		(
			await testDb
				.insert(eventSessions)
				.values({
					eventId,
					serviceId,
					startTime: new Date(start),
					endTime: new Date(end),
					totalCapacity: capacity,
					availableCapacity: capacity,
					allowWaitlist: true,
					published: true,
				})
				.returning()
		)[0].id;
	const dinner = await service(day.id, 'dinner');
	late = await seating(dinner, `${DAY}T20:15:00Z`, `${DAY}T23:30:00Z`, 4);
	early = await seating(dinner, `${DAY}T18:00:00Z`, `${DAY}T20:00:00Z`, 10);
	lunch = await seating(await service(day.id, 'lunch'), `${DAY}T11:00:00Z`, `${DAY}T13:00:00Z`, null);
	nextDay = await seating(await service(after.id, 'dinner'), '2027-01-23T18:00:00Z', '2027-01-23T20:00:00Z', null);
});
afterEach(() => vi.useRealTimers());
afterAll(closeTestDatabase);

/** A confirmed Reservation, its seats taken from its Seating. */
async function booked(more: Partial<typeof reservations.$inferInsert> = {}) {
	const [row] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: early,
			guestEmail: 'paul@example.com',
			guestName: 'Paul Martin',
			guestFirstName: 'Paul',
			guestLastName: 'Martin',
			locale: 'fr',
			quantity: 2,
			totalAmount: 13000,
			depositAmount: 5000,
			balanceAmount: 8000,
			giftCardAmount: 1000,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date('2027-01-01T11:00:00Z'),
			...more,
		})
		.returning();
	const seating = await seatingRow(row.eventSessionId);
	if (seating.availableCapacity !== null) {
		await testDb
			.update(eventSessions)
			.set({ availableCapacity: Math.max(0, seating.availableCapacity - row.quantity) })
			.where(eq(eventSessions.id, seating.id));
	}
	return row;
}

const seatingRow = async (id: string) => (await testDb.select().from(eventSessions).where(eq(eventSessions.id, id)))[0];
const rowOf = async (id: string) => (await testDb.select().from(reservations).where(eq(reservations.id, id)))[0];
const free = async (id: string) => (await seatingRow(id)).availableCapacity;
const journal = () => testDb.select().from(auditLog);

const page = () => import('../../src/routes/(admin)/admin/reservations/[id]/+page.server');
const event = (id: string) => ({ params: { id }, locals: { user: { id: adminId, role: 'admin' } } });

async function move(id: string, to: string, from = early, locals: unknown = event(id).locals) {
	const body = new FormData();
	body.set('fromSeatingId', from);
	body.set('toSeatingId', to);
	const request = new Request('http://x', { method: 'POST', body });
	return (await page()).actions.move({ ...event(id), locals, request } as never) as Promise<Record<string, any>>;
}

/** What « Déplacer » offers, its spaces made ordinary. */
async function choices(id: string) {
	const data = (await (await page()).load(event(id) as never)) as { move: import('../../src/lib/server/services/moves').MoveChoices | null };
	return data.move && {
		...data.move,
		meal: plain(data.move.meal),
		times: data.move.times.map((time) => ({ ...time, hour: plain(time.hour) })),
	};
}

async function expectRefused(id: string, to: string, sentence: string | RegExp, from = early) {
	const before = await rowOf(id);
	const result = await move(id, to, from);
	expect(result).toMatchObject({ status: 400, data: { field: 'toSeatingId' } });
	expect(plain(result.data.error)).toMatch(sentence);
	expect(await rowOf(id)).toEqual(before);
	expect(await journal()).toEqual([]);
	expect(queueEmail).not.toHaveBeenCalled();
}

describe('an Admin moves a Guest', () => {
	it('three weeks before: only the time changes, and both have the right places', async () => {
		const party = await booked();
		await testDb.update(reservations).set({ reminderSent1Week: true }).where(eq(reservations.id, party.id));
		const before = await rowOf(party.id);
		expect([await free(early), await free(late)]).toEqual([8, 4]);

		const result = await move(party.id, late);
		expect(result).toMatchObject({ success: true, email: 'sent', seatsLeft: 2 });
		expect(plain(result.message)).toBe('On attend Paul Martin à 21 h 15.');

		expect(await rowOf(party.id)).toEqual({
			...before,
			eventSessionId: late,
			lastMovedAt: THREE_WEEKS_BEFORE,
			lastMovedBy: adminId,
			updatedAt: THREE_WEEKS_BEFORE,
		});
		expect([await free(early), await free(late)]).toEqual([10, 2]);
	});

	it('during the meal, and again afterwards', async () => {
		vi.setSystemTime(DURING);
		const party = await booked();
		expect(await move(party.id, late)).toMatchObject({ success: true });
		expect(await move(party.id, early, late)).toMatchObject({ success: true });
		expect((await rowOf(party.id)).eventSessionId).toBe(early);
		expect([await free(early), await free(late)]).toEqual([8, 4]);
		expect(await journal()).toHaveLength(2);
	});

	it('after midnight, while the dinner goes on, but not once it is over', async () => {
		const party = await booked();
		vi.setSystemTime(new Date('2027-01-22T23:30:00Z'));
		await expectRefused(party.id, late, /^Ce repas est terminé/);
		expect(await choices(party.id)).toBeNull();
		vi.setSystemTime(new Date('2027-01-22T23:15:00Z'));
		expect((await choices(party.id))?.times).toHaveLength(2);
		expect(await move(party.id, late)).toMatchObject({ success: true });
	});

	it('writes both hours in the Journal, and nothing of the Guest', async () => {
		const party = await booked();
		await move(party.id, late);
		const [line] = await journal();
		expect(line).toMatchObject({ adminId, action: 'reservation.moved', entityType: 'reservation', entityId: party.id });
		expect(line.metadata).toEqual({
			reservationId: party.id,
			fromSeatingId: early,
			toSeatingId: late,
			quantity: 2,
			from: { start: '2027-01-22T18:00:00.000Z', timeZone: ZONE },
			to: { start: '2027-01-22T20:15:00.000Z', timeZone: ZONE },
		});
	});

	it('into a full time, closed to bookings, and says by how many', async () => {
		await booked({ eventSessionId: late, quantity: 4 });
		await testDb.update(eventSessions).set({ bookingsClosedAt: new Date() }).where(eq(eventSessions.id, late));
		const party = await booked();
		expect((await choices(party.id))?.times.map((time) => time.seatsLeft)).toEqual([8, 0]);

		const result = await move(party.id, late);
		expect(plain(result.message)).toBe('On attend Paul Martin à 21 h 15. Complet, 2 personnes de trop.');
		expect(result.seatsLeft).toBe(-2);
		expect(await free(late)).toBe(0);
	});

	it('at the same time as another Admin, towards the last places: each is told what is true', async () => {
		await booked({ eventSessionId: late, quantity: 2 });
		const [one, two] = [await booked(), await booked({ guestEmail: 'jeanne@example.com', guestName: 'Jeanne Petit' })];
		const results = await Promise.all([move(one.id, late), move(two.id, late)]);
		expect(results.map((result) => result.seatsLeft).sort((a, b) => a - b)).toEqual([-2, 0]);
		expect([await free(early), await free(late)]).toEqual([10, 0]);
	});

	it('at the same time as a colleague who moves the same Guest: one Move, one email', async () => {
		const party = await booked();
		const results = await Promise.all([move(party.id, late), move(party.id, late)]);
		expect(results.filter((result) => result.success)).toHaveLength(1);
		const refused = results.find((result) => !result.success)!;
		expect(plain(refused.data.error)).toBe('Cette réservation a déjà été déplacée : on attend Paul Martin à 21 h 15.');
		expect(queueEmail).toHaveBeenCalledTimes(1);
		expect(await journal()).toHaveLength(1);
		expect([await free(early), await free(late)]).toEqual([10, 2]);
	});

	it('gives the freed places back without writing to the waitlist, as on the evening', async () => {
		await testDb.insert(waitlist).values({ eventSessionId: early, email: 'wait@example.com', name: 'Léa', quantity: 2, expiresAt: new Date(`${DAY}T18:00:00Z`) });
		const party = await booked();
		await move(party.id, late);
		expect(queueEmail.mock.calls.map(([email]) => email.recipient)).toEqual(['paul@example.com']);
	});
});

describe('the Guest', () => {
	it.each([
		['fr', 'Réservation modifiée - Dîner d’hiver', 'NOUVELLE SÉANCE', /21[:h ]*15/],
		['en', 'Reservation Modified - Winter dinner', 'NEW SEATING', /9:15|21:15/],
	] as const)('is written to in their language (%s)', async (locale, subject, words, hour) => {
		const party = await booked({ locale });
		expect((await move(party.id, late)).email).toBe('sent');
		expect(queueEmail).toHaveBeenCalledTimes(1);
		const [email] = queueEmail.mock.calls[0];
		expect(email).toMatchObject({ type: 'reservation_modified', recipient: 'paul@example.com', subject });
		expect(email.textBody).toContain(words);
		expect(plain(email.textBody)).toMatch(hour);
		expect(email.textBody).toContain(`/tickets/${party.accessToken}`);
	});

	it('without an email is moved, and not written to', async () => {
		const party = await booked({ guestEmail: null, guestPhone: '+33612345678' });
		const result = await move(party.id, late);
		expect(result).toMatchObject({ success: true, email: null });
		expect(plain(result.message)).toBe('On attend Paul Martin à 21 h 15.');
		expect(queueEmail).not.toHaveBeenCalled();
	});

	it.each([
		['the queue refuses it', () => queueEmail.mockRejectedValueOnce(new Error('down'))],
		['emails are not set up', () => (brevo.on = false)],
	])('is moved, and the Admin told that the email did not leave, when %s', async (_when, fails) => {
		const party = await booked();
		fails();
		const result = await move(party.id, late);
		expect(result).toMatchObject({ success: true, email: 'failed' });
		expect(plain(result.message)).toBe('On attend Paul Martin à 21 h 15. L’email n’est pas parti.');
		expect((await rowOf(party.id)).eventSessionId).toBe(late);
	});

	it('is reminded once of each, at the new hour, and thanked once', async () => {
		const { sendEventReminders } = await import('../../src/lib/server/jobs/send-event-reminders');
		const { sendThankYouEmails } = await import('../../src/lib/server/jobs/send-thank-you-emails');
		await testDb.update(events).set({ thankYouEnabled: true, thankYouMessageFr: 'Merci' }).where(eq(events.id, eventId));
		const party = await booked();
		const said = () => queueEmail.mock.calls.map(([email]) => plain(email.textBody));

		vi.setSystemTime(new Date('2027-01-15T09:00:00Z'));
		await sendEventReminders();
		expect(said()).toHaveLength(1);
		expect(said()[0]).toMatch(/19[:h ]*00/);
		await move(party.id, late);
		queueEmail.mockClear();

		// Already reminded of the week: not again. The day before says the new hour.
		await sendEventReminders();
		expect(said()).toEqual([]);
		vi.setSystemTime(new Date('2027-01-21T09:00:00Z'));
		await sendEventReminders();
		expect(said()).toHaveLength(1);
		expect(said()[0]).toMatch(/21[:h ]*15/);
		expect(said()[0]).not.toMatch(/19[:h ]*00/);
		queueEmail.mockClear();

		await testDb.insert(checkIns).values({ reservationId: party.id, guests: 2, method: 'manual', checkedInBy: adminId });
		const morningAfter = new Date('2027-01-23T09:30:00Z');
		await sendThankYouEmails(morningAfter);
		await sendThankYouEmails(morningAfter);
		expect(said()).toHaveLength(1);
	});
});

describe('is refused, and nothing changes', () => {
	it('a Reservation cancelled meanwhile', async () => {
		const party = await booked({ status: 'cancelled' });
		await expectRefused(party.id, late, /^Cette réservation a été annulée/);
		expect(await choices(party.id)).toBeNull();
	});

	it('another meal, another day, and the time it already has', async () => {
		const party = await booked();
		await expectRefused(party.id, lunch, /autre repas/);
		await expectRefused(party.id, nextDay, /pas le même jour/);
		await expectRefused(party.id, early, 'On attend déjà Paul Martin à 19 h 00.');
	});

	it('a time removed meanwhile, or that has ended', async () => {
		const party = await booked({ eventSessionId: late });
		vi.setSystemTime(new Date('2027-01-22T20:05:00Z'));
		await expectRefused(party.id, early, /déjà terminé/, late);
		expect(await choices(party.id)).toBeNull();
		await testDb.delete(eventSessions).where(eq(eventSessions.id, early));
		await expectRefused(party.id, early, /n’existe plus/, late);
	});

	it('a page that shows an hour the Guest no longer has', async () => {
		const party = await booked({ eventSessionId: late });
		await expectRefused(party.id, early, 'Cette réservation a déjà été déplacée : on attend Paul Martin à 21 h 15.');
	});

	it('a request without a time, or written by hand', async () => {
		const party = await booked();
		await expectRefused(party.id, '', 'Choisissez un horaire.');
		await expectRefused(party.id, 'nowhere', /plus à jour/);
		await expectRefused(party.id, late, /plus à jour/, '');
	});

	it('someone who is not an Admin', async () => {
		const party = await booked();
		await expect(move(party.id, late, early, { user: { id: adminId, role: 'staff' } })).rejects.toMatchObject({ status: 403 });
		expect((await rowOf(party.id)).eventSessionId).toBe(early);
	});

	// No right of the Staff app is open outside the Day under way.
	it.each([
		['a Staff member', { kind: 'assignment', rolePermissions: ['guest_list', 'move'] }],
		['an Admin', { kind: 'admin' }],
	] as const)('%s before the day, in the Staff app', async (_who, who) => {
		const party = await booked();
		const { moveReservation } = await import('../../src/lib/server/services/moves');
		const access = staffAccess(who as StaffWho, [DAY], ZONE, THREE_WEEKS_BEFORE);
		const result = await moveReservation({ access, eventId, reservationId: party.id, toSeatingId: late, actorId: adminId });
		expect(result).toEqual({ ok: false, error: expect.stringMatching(/permission/) });
		expect((await rowOf(party.id)).eventSessionId).toBe(early);
	});
});

describe('what « Déplacer » offers', () => {
	it('the times of the meal in order, with their free places, a booking being paid for included', async () => {
		const party = await booked();
		await booked({ eventSessionId: late, quantity: 1, status: 'pending' });
		expect(await choices(party.id)).toEqual({
			meal: 'Dîner du vendredi 22 janvier',
			fromSeatingId: early,
			times: [
				{ id: early, hour: '19 h 00', seatsLeft: 8, onSale: true },
				{ id: late, hour: '21 h 15', seatsLeft: 3, onSale: true },
			],
		});
	});

	it('a time without a limit, and one that is exceeded', async () => {
		await testDb.update(eventSessions).set({ totalCapacity: null, availableCapacity: null }).where(eq(eventSessions.id, early));
		await booked({ eventSessionId: late, quantity: 5 });
		const party = await booked();
		expect((await choices(party.id))?.times.map((time) => time.seatsLeft)).toEqual([null, -1]);
	});

	it('a time taken off sale, which is said and can still be chosen', async () => {
		await testDb.update(eventSessions).set({ published: false }).where(eq(eventSessions.id, late));
		const party = await booked();
		expect((await choices(party.id))?.times.map((time) => time.onSale)).toEqual([true, false]);
		expect(await move(party.id, late)).toMatchObject({ success: true });
	});

	it('nothing when the meal has one time only', async () => {
		const party = await booked({ eventSessionId: lunch });
		expect(await choices(party.id)).toBeNull();
	});
});

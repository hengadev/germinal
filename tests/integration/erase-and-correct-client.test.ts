// @vitest-environment node
/**
 * Issue 072 — Erase a client whole, and correct them whole. Erasing a Guest empties the
 * names, emails and messages they gave or received on gift cards, and deletes the sent
 * emails to their address (a pending one stays). The nightly cleaning empties a gift card's
 * personal fields a year after its expiry. Correcting the email of a Reservation moves its
 * note and tags to the new address, unless another Reservation keeps the old one.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	eventDays,
	events,
	eventServices,
	eventSessions,
	emailQueue,
	giftCards,
	guestNotes,
	reservations,
	users,
} from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';
import { eraseGuest } from '../../src/lib/server/services/guest-erasure';
import { correctGuestDetails } from '../../src/lib/server/services/guest-details';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	get db() {
		return testDb;
	},
	runMigrations: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
}));

const { purgePersonalData } = await import('../../src/lib/server/jobs/purge-personal-data');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2030-06-01T12:00:00Z');
const daysBefore = (days: number) => new Date(NOW.getTime() - days * DAY);

beforeEach(async () => {
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

async function seedCard(
	code: string,
	fields: {
		buyer?: string;
		recipient?: string;
		expiresAt?: Date;
	} = {}
) {
	const [row] = await testDb
		.insert(giftCards)
		.values({
			code,
			initialAmount: 5000,
			balance: 5000,
			expiresAt: fields.expiresAt ?? new Date(NOW.getTime() + 300 * DAY),
			buyerFirstName: fields.buyer ? 'Jeanne' : null,
			buyerLastName: fields.buyer ? 'Example' : null,
			buyerName: fields.buyer ? 'Jeanne Example' : null,
			buyerEmail: fields.buyer ?? null,
			recipientFirstName: fields.recipient ? 'Paul' : null,
			recipientLastName: fields.recipient ? 'Example' : null,
			recipientName: fields.recipient ? 'Paul Example' : null,
			recipientEmail: fields.recipient ?? null,
			message: 'Joyeux anniversaire',
			stripeReference: 'pi_test_123',
		})
		.returning();
	return row;
}

async function seedSeating(hoursFromNow: number): Promise<string> {
	const now = new Date();
	const end = new Date(now.getTime() + hoursFromNow * 3600 * 1000);
	const date = end.toISOString().slice(0, 10);
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${date}T19:00:00Z`),
			endDate: new Date(`${date}T22:00:00Z`),
			visibility: 'public',
			timeZone: 'Europe/Paris',
		})
		.returning();
	const [day] = await testDb.insert(eventDays).values({ eventId: event.id, date }).returning();
	const [service] = await testDb
		.insert(eventServices)
		.values({ dayId: day.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: service.id,
			startTime: new Date(end.getTime() - 3600 * 1000),
			endTime: end,
		})
		.returning();
	return seating.id;
}

async function seedReservation(email: string, seatingId?: string, note?: string) {
	const [row] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId ?? (await seedSeating(-48)),
			guestEmail: email,
			guestName: 'Jeanne Example',
			guestFirstName: 'Jeanne',
			guestLastName: 'Example',
			guestPhone: '+33612345678',
			quantity: 2,
			totalAmount: 5000,
			depositAmount: 5000,
			balanceAmount: 0,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(NOW.getTime() + 3600 * 1000),
		})
		.returning();
	if (note) await testDb.insert(guestNotes).values({ email: email.toLowerCase(), note, tags: ['vip'] });
	return row;
}

describe('eraseGuest and gift cards (issue 072)', () => {
	it('empties the buyer side only, keeping the code, amounts and Stripe reference', async () => {
		const card = await seedCard('GERM-AAAA-0001', { buyer: 'jeanne@example.com' });
		const result = await eraseGuest('jeanne@example.com', NOW);
		expect(result.ok).toBe(true);
		expect(result.counts?.giftCardsEmptied).toBe(1);

		const [after] = await testDb.select().from(giftCards).where(eq(giftCards.id, card.id));
		expect(after.buyerName).toBeNull();
		expect(after.buyerFirstName).toBeNull();
		expect(after.buyerEmail).toBeNull();
		expect(after.message).toBeNull();
		expect(after.code).toBe('GERM-AAAA-0001');
		expect(after.initialAmount).toBe(5000);
		expect(after.stripeReference).toBe('pi_test_123');
	});

	it('empties the recipient side only', async () => {
		const card = await seedCard('GERM-AAAA-0002', { buyer: 'buyer@example.com', recipient: 'jeanne@example.com' });
		const result = await eraseGuest('jeanne@example.com', NOW);
		expect(result.counts?.giftCardsEmptied).toBe(1);

		const [after] = await testDb.select().from(giftCards).where(eq(giftCards.id, card.id));
		expect(after.recipientName).toBeNull();
		expect(after.recipientEmail).toBeNull();
		expect(after.buyerEmail).toBe('buyer@example.com');
		expect(after.buyerName).toBe('Jeanne Example');
		expect(after.message).toBeNull();
	});

	it('counts a card once when the address is both buyer and recipient', async () => {
		await seedCard('GERM-AAAA-0003', { buyer: 'jeanne@example.com', recipient: 'jeanne@example.com' });
		const result = await eraseGuest('jeanne@example.com', NOW);
		expect(result.counts?.giftCardsEmptied).toBe(1);
	});

	it('matches an address with capitals and spaces', async () => {
		const card = await seedCard('GERM-AAAA-0004', { buyer: '  Jeanne@Example.COM ' });
		const result = await eraseGuest('jeanne@example.com', NOW);
		expect(result.counts?.giftCardsEmptied).toBe(1);
		const [after] = await testDb.select().from(giftCards).where(eq(giftCards.id, card.id));
		expect(after.buyerEmail).toBeNull();
	});

	it('deletes sent emails to the address but keeps the pending ones', async () => {
		const base = { type: 'ticket_confirmation', subject: 'Billet', textBody: 'x', htmlBody: '<p>x</p>' };
		await testDb.insert(emailQueue).values([
			{ ...base, recipient: 'jeanne@example.com', status: 'sent' },
			{ ...base, recipient: 'jeanne@example.com', status: 'failed' },
			{ ...base, recipient: 'jeanne@example.com', status: 'pending' },
			{ ...base, recipient: 'other@example.com', status: 'sent' },
		]);
		const result = await eraseGuest('jeanne@example.com', NOW);
		expect(result.counts?.emailsDeleted).toBe(2);

		const left = await testDb.select().from(emailQueue);
		expect(left.map((row) => [row.recipient, row.status]).sort()).toEqual([
			['jeanne@example.com', 'pending'],
			['other@example.com', 'sent'],
		]);
	});
});

describe('purge of gift card personal fields (issue 072)', () => {
	it('empties a card expired 366 days ago and keeps one expired 364 days ago', async () => {
		const old = await seedCard('GERM-BBBB-0001', {
			buyer: 'old@example.com',
			expiresAt: daysBefore(366),
		});
		const recent = await seedCard('GERM-BBBB-0002', {
			buyer: 'recent@example.com',
			expiresAt: daysBefore(364),
		});

		const result = await purgePersonalData(NOW);
		expect(result.giftCardsEmptied).toBe(1);

		const [oldAfter] = await testDb.select().from(giftCards).where(eq(giftCards.id, old.id));
		expect(oldAfter.buyerEmail).toBeNull();
		expect(oldAfter.message).toBeNull();
		expect(oldAfter.code).toBe('GERM-BBBB-0001');

		const [recentAfter] = await testDb.select().from(giftCards).where(eq(giftCards.id, recent.id));
		expect(recentAfter.buyerEmail).toBe('recent@example.com');
		expect(recentAfter.message).toBe('Joyeux anniversaire');
	});
});

describe('correcting the email of a Reservation moves its note (issue 072)', () => {
	const shown = (email: string) => ({
		firstName: 'Jeanne',
		lastName: 'Example',
		email,
		phone: '+33612345678',
		dietary: '',
	});

	async function seedAdmin() {
		const [admin] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Min', passwordHash: 'x', role: 'admin' })
			.returning();
		return admin.id;
	}

	it('moves the note and the tags when no other Reservation keeps the old address', async () => {
		const actorId = await seedAdmin();
		const reservation = await seedReservation('old@example.com', undefined, 'Préfère la terrasse');

		const result = await correctGuestDetails({
			reservationId: reservation.id,
			actorId,
			shown: shown('old@example.com'),
			typed: shown('new@example.com'),
			consent: true,
		});
		expect(result.ok).toBe(true);

		const notes = await testDb.select().from(guestNotes);
		expect(notes).toHaveLength(1);
		expect(notes[0].email).toBe('new@example.com');
		expect(notes[0].note).toBe('Préfère la terrasse');
		expect(notes[0].tags).toEqual(['vip']);
	});

	it('joins both texts, the old one after, and the tags without doubles', async () => {
		const actorId = await seedAdmin();
		const reservation = await seedReservation('old@example.com', undefined, 'Ancienne note');
		await testDb.insert(guestNotes).values({ email: 'new@example.com', note: 'Nouvelle note', tags: ['vip', 'presse'] });

		await correctGuestDetails({
			reservationId: reservation.id,
			actorId,
			shown: shown('old@example.com'),
			typed: shown('new@example.com'),
			consent: true,
		});

		const [note] = await testDb.select().from(guestNotes).where(eq(guestNotes.email, 'new@example.com'));
		expect(note.note).toBe('Nouvelle note\n\nAncienne note');
		expect(note.tags).toEqual(['vip', 'presse']);
		expect(await testDb.select().from(guestNotes).where(eq(guestNotes.email, 'old@example.com'))).toHaveLength(0);
	});

	it('leaves the note in place when another Reservation keeps the old address', async () => {
		const actorId = await seedAdmin();
		const seating = await seedSeating(-72);
		const reservation = await seedReservation('old@example.com', seating, 'Reste ici');
		await seedReservation('old@example.com', seating);

		await correctGuestDetails({
			reservationId: reservation.id,
			actorId,
			shown: shown('old@example.com'),
			typed: shown('new@example.com'),
			consent: true,
		});

		const notes = await testDb.select().from(guestNotes);
		expect(notes.map((row) => row.email)).toEqual(['old@example.com']);
		expect(notes[0].note).toBe('Reste ici');
	});
});

// @vitest-environment node
//
// Issue 069 — the Ticket says what the door sees: what was paid on site and
// what is left, on the page and in a Ticket sent again.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, reservations, users } from '../../src/lib/server/db/schema';
import { balanceToCollect } from '../../src/lib/utils/balance-due';
import { dayOf } from '../../src/lib/utils/event-time';
import { staffAccess } from '../../src/lib/staff/access';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
}));
// The sending is stopped; the text of the email is the real one.
vi.mock('../../src/lib/server/services/email', async (original) => ({
	...(await original<typeof import('../../src/lib/server/services/email')>()),
	sendTicketConfirmationEmail: vi.fn(),
	sendReservationModifiedEmail: vi.fn(),
}));
vi.mock('../../src/lib/server/services/sms', () => ({
	sendTicketConfirmationSMS: vi.fn(),
	sendTicketReminderSMS: vi.fn(),
}));

beforeEach(async () => {
	await setupTestDatabase();
	vi.clearAllMocks();
});

afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';
const now = new Date();
const today = dayOf(now, ZONE);

/** A Seating at 25,00 € today, and a party of four with 30,00 € paid online. */
async function seed(overrides: Partial<typeof reservations.$inferInsert> = {}) {
	const [actor] = await testDb
		.insert(users)
		.values({ email: `door-${crypto.randomUUID()}@example.com`, firstName: 'Jean', lastName: 'Porte', passwordHash: 'x', role: 'staff' })
		.returning();
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${today}T19:00:00Z`),
			endDate: new Date(`${today}T22:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const startTime = new Date(`${today}T19:00:00Z`);
	const endTime = new Date(`${today}T21:00:00Z`);
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime, endTime, totalCapacity: 40, availableCapacity: 36 })
		.returning();
	const [party] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id,
			guestEmail: 'alice@example.com',
			guestName: 'Alice Martin',
			locale: 'fr',
			quantity: 4,
			totalAmount: 10000,
			depositAmount: 3000,
			balanceAmount: 7000,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(now.getTime() + 3600 * 1000),
			...overrides,
		})
		.returning();
	return { event, party, actorId: actor.id };
}

type Seeded = Awaited<ReturnType<typeof seed>>;

async function ticket({ party }: Seeded) {
	const { load } = await import('../../src/routes/(public)/tickets/[token]/+page.server');
	const data = await load({ params: { token: party.accessToken } } as never);
	return data.reservation;
}

const amounts = async (s: Seeded) => {
	const r = await ticket(s);
	return { paid: r.paidOnSite, left: r.balanceToCollect };
};

const balance = () => import('../../src/lib/server/services/balance');

async function payByCard(s: Seeded, amount: number) {
	const { issueGiftCard } = await import('../../src/lib/server/services/gift-cards');
	const card = await issueGiftCard({ amount, origin: 'admin' });
	const result = await (await balance()).settleBalanceWithGiftCard({
		access: staffAccess({ kind: 'admin' }, [today], ZONE, now),
		eventId: s.event.id,
		reservationId: s.party.id,
		actorId: s.actorId,
		code: card.code,
	});
	expect(result).toMatchObject({ ok: true });
}

async function payOnTerminal(s: Seeded) {
	const result = await (await balance()).settleBalanceAsAdmin({ reservationId: s.party.id, actorId: s.actorId });
	expect(result).toEqual({ ok: true });
}

/** The text of the Ticket sent again by the Admin, then by « find my ticket ». */
async function sentAgain(s: Seeded): Promise<string[]> {
	const email = await import('../../src/lib/server/services/email');
	const { sendReservationReminder, resendTicketsForEmail } = await import('../../src/lib/server/services/reservations');
	vi.mocked(email.sendTicketConfirmationEmail).mockClear();
	// A Ticket is sent again until the meal ends: the clock stays before it, whatever the hour.
	vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${today}T12:00:00Z`) });
	await sendReservationReminder(s.party.id);
	vi.useRealTimers();
	await resendTicketsForEmail('alice@example.com');
	const calls = vi.mocked(email.sendTicketConfirmationEmail).mock.calls;
	expect(calls).toHaveLength(2);
	return calls.map(([data]) => email.generateTicketTextTemplate(data) + email.generateTicketHtmlTemplate(data));
}

describe('the amounts of the Ticket', () => {
	it('nothing paid on site: the whole Balance is left', async () => {
		const s = await seed();
		expect(await amounts(s)).toEqual({ paid: 0, left: 7000 });
		for (const text of await sentAgain(s)) {
			expect(text).toMatch(/Reste à régler sur place :?\D*70,00/);
			expect(text).not.toContain('Réglé sur place');
		}
	});

	it('a part paid with a gift card at the door: what was paid and what is left', async () => {
		const s = await seed();
		await payByCard(s, 2550);
		expect(await amounts(s)).toEqual({ paid: 2550, left: 4450 });
		for (const text of await sentAgain(s)) {
			expect(text).toMatch(/Réglé sur place :?\D*25,50/);
			expect(text).toMatch(/Reste à régler sur place :?\D*44,50/);
			// In the text and in the page of the email, so that the amounts add up in both.
			expect(text.match(/Réglé sur place/g)).toHaveLength(2);
			expect(text).not.toMatch(/70,00/);
		}
	});

	it('a gift card then the terminal: all of it paid, nothing left', async () => {
		const s = await seed();
		await payByCard(s, 2550);
		await payOnTerminal(s);
		expect(await amounts(s)).toEqual({ paid: 7000, left: 0 });
		for (const text of await sentAgain(s)) {
			expect(text).toMatch(/Réglé sur place :?\D*70,00/);
			expect(text).toContain('Solde réglé');
			expect(text).not.toContain('Reste à régler');
		}
	});

	it('a party that grew after paying: the difference is left, as for the door', async () => {
		const s = await seed();
		await payOnTerminal(s);
		const { changeGuests } = await import('../../src/lib/server/services/party-size');
		expect(await changeGuests({ reservationId: s.party.id, quantity: 5, actorId: s.actorId })).toMatchObject({ ok: true });

		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, s.party.id));
		const atTheDoor = balanceToCollect({ ...row, giftCardPaidAtDoor: 0 });
		expect(atTheDoor).toBeGreaterThan(0);
		expect(await amounts(s)).toEqual({ paid: 7000, left: atTheDoor });
	});

	it('a Balance taken back: nothing was paid on site any more', async () => {
		const s = await seed();
		await payByCard(s, 2000);
		await payOnTerminal(s);
		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, s.party.id));
		const undone = await (await balance()).undoSettleBalanceAsAdmin({
			reservationId: s.party.id,
			settledAt: row.balanceSettledAt!,
			actorId: s.actorId,
		});
		expect(undone).toEqual({ ok: true });
		// The gift card part paid before the settlement stays paid.
		expect(await amounts(s)).toEqual({ paid: 2000, left: 5000 });
	});

	it('a cancelled Reservation asks for nothing', async () => {
		const s = await seed({ status: 'cancelled' });
		expect(await amounts(s)).toEqual({ paid: 0, left: null });
	});

	it('an offered party has nothing to pay', async () => {
		const s = await seed({ isComp: true, totalAmount: 0, depositAmount: 0, balanceAmount: 0 });
		expect(await amounts(s)).toEqual({ paid: 0, left: 0 });
	});

	it('a party made on the spot, without a payment online', async () => {
		const s = await seed({ depositAmount: 0, balanceAmount: 10000, origin: 'walk_in' });
		await payOnTerminal(s);
		expect(await amounts(s)).toEqual({ paid: 10000, left: 0 });
	});

	it('says nothing about who took the money, nor when', async () => {
		const s = await seed();
		await payOnTerminal(s);
		const r = await ticket(s);
		expect(Object.keys(r).filter((key) => /settled|actor|madeBy/i.test(key))).toEqual([]);
		expect(JSON.stringify(r)).not.toContain(s.actorId);
	});
});

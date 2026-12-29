// @vitest-environment node
/**
 * Issue 046 — change a confirmed Reservation's number of Guests: the
 * Seating's seats move (additions may go beyond capacity, removals give
 * them back), the money follows the quote, the settled mark is cleared
 * when the Balance grows, the change is audited, and the Guest is emailed
 * with the new number and what is left to pay on site.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	auditLog,
	checkIns,
	events,
	eventDays,
	eventServices,
	eventSessions,
	giftCardLedger,
	giftCards,
	payments,
	reservations,
	users,
} from '../../src/lib/server/db/schema';
import { balanceToCollect } from '../../src/lib/utils/balance-due';
import { partySizeChangedFr } from '../../src/lib/utils/party-size';
import { generateGiftCardCode, normaliseGiftCardCode } from '../../src/lib/utils/gift-card';
import { staffAccess } from '../../src/lib/staff/access';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';
import { MEANS, payDepositBy, type Means } from '../fixtures/deposits';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
}));

// Email mocked at the service boundary (prior art: moves.test.ts).
const sendReservationModifiedEmailMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../../src/lib/server/services/email', () => ({
	sendReservationModifiedEmail: sendReservationModifiedEmailMock,
}));

// Stripe mocked at the service boundary (prior art: cancel-with-policy-refund).
const createRefundMock = vi.fn(async (_paymentIntentId: string, amount?: number) => ({
	id: 're_test_mock',
	amount: amount ?? 0,
	status: 'succeeded',
}));
vi.mock('../../src/lib/server/services/stripe', () => ({
	createRefund: createRefundMock,
}));

beforeEach(async () => {
	await setupTestDatabase();
	sendReservationModifiedEmailMock.mockClear();
	createRefundMock.mockClear();
	createRefundMock.mockImplementation(async (_pi: string, amount?: number) => ({
		id: 're_test_mock',
		amount: amount ?? 0,
		status: 'succeeded',
	}));
});

afterAll(async () => {
	await closeTestDatabase();
});

/**
 * An Event with one Day, one dinner Service and one Seating of 10 seats
 * (8 available), plus an Admin actor.
 */
async function seed() {
	const [actor] = await testDb
		.insert(users)
		.values({
			email: `actor-${crypto.randomUUID()}@example.com`,
			firstName: 'Anne',
			lastName: 'Mine',
			passwordHash: 'x',
			role: 'admin',
		})
		.returning();
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date('2030-05-01T12:00:00Z'),
			endDate: new Date('2030-05-02T22:00:00Z'),
			visibility: 'public',
			timeZone: 'Europe/Paris',
		})
		.returning();
	const [day] = await testDb
		.insert(eventDays)
		.values({ eventId: event.id, date: '2030-05-01' })
		.returning();
	const [dinner] = await testDb
		.insert(eventServices)
		.values({ dayId: day.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: dinner.id,
			startTime: new Date('2030-05-01T19:00:00Z'),
			endTime: new Date('2030-05-01T21:00:00Z'),
			totalCapacity: 10,
			availableCapacity: 8,
		})
		.returning();

	// 4 Guests at 25.00: total 100.00, Deposit 50.00 paid online,
	// Balance 50.00 on site.
	async function reservation(opts: { locale?: 'fr' | 'en'; isComp?: boolean } = {}) {
		const [row] = await testDb
			.insert(reservations)
			.values({
				eventSessionId: seating.id,
				guestEmail: `guest-${crypto.randomUUID()}@example.com`,
				guestName: 'Alice Martin',
				locale: opts.locale ?? null,
				isComp: opts.isComp ?? false,
				quantity: 4,
				totalAmount: opts.isComp ? 0 : 10000,
				depositAmount: opts.isComp ? 0 : 5000,
				balanceAmount: opts.isComp ? 0 : 5000,
				currency: 'EUR',
				status: 'confirmed',
				accessToken: crypto.randomUUID().replace(/-/g, ''),
				expiresAt: new Date(Date.now() + 3600 * 1000),
			})
			.returning();
		if (!opts.isComp) {
			await testDb.insert(payments).values({
				reservationId: row.id,
				stripePaymentIntentId: `pi_${crypto.randomUUID()}`,
				amount: 5000,
				status: 'succeeded',
				idempotencyKey: crypto.randomUUID(),
			});
			const [withPayment] = await testDb
				.update(reservations)
				.set({ paymentId: null })
				.where(eq(reservations.id, row.id))
				.returning({ id: reservations.id });
			// Link the payment we just created.
			const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, row.id));
			await testDb.update(reservations).set({ paymentId: payment.id }).where(eq(reservations.id, withPayment.id));
		}
		return row;
	}

	return { event, seating, actor, reservation };
}

const svc = () => import('../../src/lib/server/services/party-size');

describe('changeGuests', () => {
	it('adds Guests: seats taken, total and Balance grow, settled mark cleared, audited, email queued', async () => {
		const s = await seed();
		const party = await s.reservation();
		await testDb
			.update(reservations)
			.set({ balanceSettledAt: new Date(), balanceSettledBy: s.actor.id, balanceSettledAmount: 5000 })
			.where(eq(reservations.id, party.id));

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 6,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: true, overflow: 0, quantity: 6, balance: 10000 });

		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, party.id));
		expect(row.quantity).toBe(6);
		expect(row.totalAmount).toBe(15000);
		expect(row.balanceAmount).toBe(10000);
		// The settled mark is cleared, the amount stays: only the extra is due.
		expect(row.balanceSettledAmount).toBe(5000);
		expect(row.balanceSettledAt).toBeNull();
		expect(row.balanceSettledBy).toBeNull();
		// The Ticket keeps working.
		expect(row.accessToken).toBe(party.accessToken);

		const [seatingRow] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, s.seating.id));
		expect(seatingRow.availableCapacity).toBe(6);

		const [audit] = await testDb.select().from(auditLog).where(eq(auditLog.entityId, party.id));
		expect(audit.action).toBe('reservation.change_guests');
		expect(audit.adminId).toBe(s.actor.id);
		expect(audit.metadata).toMatchObject({
			before: { quantity: 4, total: 10000, balance: 5000 },
			after: { quantity: 6, total: 15000, balance: 10000 },
		});

		expect(sendReservationModifiedEmailMock).toHaveBeenCalledTimes(1);
		const email = sendReservationModifiedEmailMock.mock.calls[0][0];
		expect(email.guestEmail).toBe(party.guestEmail);
		expect(email.partyChange).toEqual({ quantity: 6, balanceDue: 5000, currency: 'EUR' });
	});

	it('removes Guests: seats given back and the Balance shrinks first', async () => {
		const s = await seed();
		const party = await s.reservation();

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 2,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: true, quantity: 2, total: 5000, balance: 0 });

		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, party.id));
		expect(row.totalAmount).toBe(5000);
		expect(row.balanceAmount).toBe(0);

		const [seatingRow] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, s.seating.id));
		// The party still holds 2 of the 10 seats.
		expect(seatingRow.availableCapacity).toBe(8);
	});

	it('goes beyond capacity without refusing, and says by how much', async () => {
		const s = await seed();
		const party = await s.reservation();
		await testDb
			.update(eventSessions)
			.set({ availableCapacity: 1 })
			.where(eq(eventSessions.id, s.seating.id));

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 6,
			actorId: s.actor.id,
		});
		// 2 added, 1 available: one seat beyond.
		expect(result).toMatchObject({ ok: true, overflow: 1 });

		const [seatingRow] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, s.seating.id));
		expect(seatingRow.availableCapacity).toBe(0);
	});

	it('refuses below the Guests already checked in', async () => {
		const s = await seed();
		const party = await s.reservation();
		await testDb.insert(checkIns).values({
			reservationId: party.id,
			guests: 3,
			method: 'manual',
			checkedInBy: s.actor.id,
		});

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 2,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: false });
		expect(!result.ok && result.error).toContain('3');
	});

	it('an over-paid removal without a refund requested changes everything, refunds nothing', async () => {
		const s = await seed();
		const party = await s.reservation();

		// Down to 1 Guest: total 2500 < the 5000 Deposit paid → 2500 over-paid.
		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 1,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: true, quantity: 1, total: 2500, balance: 0, refunded: 0 });

		expect(createRefundMock).not.toHaveBeenCalled();
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, party.id));
		expect(payment.refundedAmount).toBe(0);
	});

	it('refunds the over-paid amount once, even if the action is retried', async () => {
		const s = await seed();
		const party = await s.reservation();

		const first = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 1,
			refundAmount: 2500,
			actorId: s.actor.id,
		});
		expect(first).toMatchObject({ ok: true, quantity: 1, refunded: 2500 });

		expect(createRefundMock).toHaveBeenCalledTimes(1);
		expect(createRefundMock).toHaveBeenCalledWith(
			expect.any(String),
			2500,
			{ idempotencyKey: expect.stringContaining(`party-size:${party.id}:4->1:`) }
		);
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, party.id));
		expect(payment.refundedAmount).toBe(2500);
		expect(payment.status).toBe('partially_refunded');

		// A retried action finds the quantity already changed: a no-op that
		// refunds nothing more.
		const retry = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 1,
			refundAmount: 2500,
			actorId: s.actor.id,
		});
		expect(retry).toMatchObject({ ok: true, quantity: 1, refunded: 0 });
		expect(createRefundMock).toHaveBeenCalledTimes(1);
		const [after] = await testDb.select().from(payments).where(eq(payments.reservationId, party.id));
		expect(after.refundedAmount).toBe(2500);

		// The audit records the refund, and the email mentions it.
		const audits = await testDb.select().from(auditLog).where(eq(auditLog.entityId, party.id));
		expect(audits.some((a) => (a.metadata as Record<string, number>).refundAmount === 2500)).toBe(true);
		expect(sendReservationModifiedEmailMock.mock.calls[0][0].partyChange).toEqual({
			quantity: 1,
			balanceDue: 0,
			currency: 'EUR',
			refundedAmount: 2500,
		});
	});

	it('a refund never exceeds the over-paid or refundable amount', async () => {
		const s = await seed();
		const party = await s.reservation();
		// 1000 already refunded: only 1500 is over-paid down to 1 Guest.
		await testDb
			.update(payments)
			.set({ refundedAmount: 1000, status: 'partially_refunded' })
			.where(eq(payments.reservationId, party.id));

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 1,
			refundAmount: 99999,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: true, refunded: 1500 });
		expect(createRefundMock).toHaveBeenCalledWith(expect.any(String), 1500, expect.anything());
	});

	it('a Stripe failure leaves the change done and the failure recorded on the Payment', async () => {
		const s = await seed();
		const party = await s.reservation();
		createRefundMock.mockRejectedValueOnce(new Error('Stripe is down'));

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 1,
			refundAmount: 2500,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: true, quantity: 1, total: 2500 });

		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, party.id));
		expect(row.quantity).toBe(1);
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, party.id));
		expect(payment.refundedAmount).toBe(0);
		expect(payment.lastError).toContain('Stripe is down');
	});

	it('refuses a Reservation that is not confirmed', async () => {
		const s = await seed();
		const party = await s.reservation();
		await testDb
			.update(reservations)
			.set({ status: 'cancelled' })
			.where(eq(reservations.id, party.id));

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 5,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: false });
	});

	it('a Comp changes only its quantity: no money involved', async () => {
		const s = await seed();
		const party = await s.reservation({ isComp: true });

		const result = await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 7,
			actorId: s.actor.id,
		});
		expect(result).toMatchObject({ ok: true, quantity: 7, total: 0, balance: 0 });

		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, party.id));
		expect(row.quantity).toBe(7);
		expect(row.totalAmount).toBe(0);
		expect(row.balanceAmount).toBe(0);
	});

	it('emails the Guest in their language with the amount left to pay on site', async () => {
		const s = await seed();
		const party = await s.reservation({ locale: 'fr' });

		await (await svc()).changeGuests({
			reservationId: party.id,
			quantity: 3,
			actorId: s.actor.id,
		});

		expect(sendReservationModifiedEmailMock).toHaveBeenCalledTimes(1);
		const email = sendReservationModifiedEmailMock.mock.calls[0][0];
		expect(email.locale).toBe('fr');
		expect(email.eventTitle).toBe('Dîner');
		expect(email.partyChange).toEqual({ quantity: 3, balanceDue: 2500, currency: 'EUR' });
	});
});

describe('changeGuests after a payment on site', () => {
	/** A confirmed party at 85.00 a Guest, everything on site. */
	async function party(quantity: number) {
		const s = await seed();
		const [row] = await testDb
			.insert(reservations)
			.values({
				eventSessionId: s.seating.id,
				guestEmail: 'alice@example.com',
				guestName: 'Alice Martin',
				quantity,
				totalAmount: quantity * 8500,
				depositAmount: 0,
				balanceAmount: quantity * 8500,
				currency: 'EUR',
				status: 'confirmed',
				accessToken: crypto.randomUUID().replace(/-/g, ''),
				expiresAt: new Date(Date.now() + 3600 * 1000),
			})
			.returning();
		const read = async () => (await testDb.select().from(reservations).where(eq(reservations.id, row.id)))[0];
		const change = async (to: number) =>
			(await svc()).changeGuests({ reservationId: row.id, quantity: to, actorId: s.actor.id });
		const settle = async () => {
			const { settleBalanceAsAdmin } = await import('../../src/lib/server/services/balance');
			expect(await settleBalanceAsAdmin({ reservationId: row.id, actorId: s.actor.id })).toEqual({ ok: true });
		};
		const collected = async () => {
			const { getEventMoney } = await import('../../src/lib/server/services/event-money');
			return (await getEventMoney(s.event.id))[0]?.balancesCollected;
		};
		/** Settle the whole Balance with a new gift card, as at the door. */
		const settleWithCard = async (expiresAt = new Date('2199-01-01')) => {
			const [card] = await testDb
				.insert(giftCards)
				.values({ code: normaliseGiftCardCode(generateGiftCardCode()), initialAmount: 50000, balance: 50000 - row.balanceAmount, expiresAt })
				.returning();
			await testDb
				.insert(giftCardLedger)
				.values({ giftCardId: card.id, amount: -row.balanceAmount, reason: 'door', reservationId: row.id });
			await testDb
				.update(reservations)
				.set({ balanceSettledAt: new Date(), balanceSettledBy: s.actor.id })
				.where(eq(reservations.id, row.id));
			return async () => (await testDb.select().from(giftCards).where(eq(giftCards.id, card.id)))[0].balance;
		};
		/** What Staff do at the door, on the Day itself. */
		const atTheDoor = {
			access: staffAccess({ kind: 'admin' }, ['2030-05-01'], 'Europe/Paris', s.seating.startTime),
			eventId: s.event.id,
			reservationId: row.id,
			actorId: s.actor.id,
		};
		const undo = async () => {
			const { undoSettleBalance } = await import('../../src/lib/server/services/balance');
			expect(await undoSettleBalance(atTheDoor)).toEqual({ ok: true });
		};
		return { ...s, id: row.id, read, change, settle, collected, settleWithCard, atTheDoor, undo };
	}

	it('3 settled, then 4: only the difference is due, until someone settles it', async () => {
		const p = await party(3);
		await p.settle();
		const result = await p.change(4);
		expect(result).toMatchObject({ ok: true, balance: 34000, onSite: { alreadyPaid: 25500, toCollect: 8500 } });
		expect(sendReservationModifiedEmailMock.mock.calls[0][0].partyChange.balanceDue).toBe(8500);
		expect(await p.read()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 25500 });
		// What was paid stays in the recap.
		expect(await p.collected()).toBe(25500);

		await p.settle();
		expect(balanceToCollect({ ...(await p.read()), giftCardPaidAtDoor: 0 })).toBe(0);
		expect(await p.collected()).toBe(34000);
	});

	it('4 settled, then 2: the difference is given back, and a third time around it is due again', async () => {
		const p = await party(4);
		await p.settle();
		expect(await p.change(2)).toMatchObject({ ok: true, onSite: { alreadyPaid: 34000, toCollect: 0, toGiveBack: 17000 } });
		expect(sendReservationModifiedEmailMock.mock.calls[0][0].partyChange.balanceDue).toBe(0);
		const row = await p.read();
		expect(row.balanceSettledAt).not.toBeNull();
		expect(row.balanceSettledAmount).toBe(17000);
		expect(await p.collected()).toBe(17000);
		const [audit] = await testDb.select().from(auditLog).where(eq(auditLog.action, 'reservation.change_guests'));
		expect(audit.metadata).toMatchObject({ givenBackOnSite: 17000 });

		expect(await p.change(4)).toMatchObject({ ok: true, onSite: { alreadyPaid: 17000, toCollect: 17000 } });
		expect((await p.read()).balanceSettledAt).toBeNull();
	});

	it('grown, then back to what was paid: settled again, by whoever made the change', async () => {
		const p = await party(3);
		await p.settle();
		await p.change(4);
		expect(await p.change(3)).toMatchObject({ ok: true, onSite: { toCollect: 0, toGiveBack: 0 } });
		const row = await p.read();
		expect(row.balanceSettledAt).not.toBeNull();
		expect(row.balanceSettledBy).toBe(p.actor.id);
		expect(row.balanceSettledAmount).toBe(25500);
	});

	it('a wrong tap on the difference is undone alone: what was paid before stays', async () => {
		const p = await party(3);
		await p.settle();
		await p.change(4);
		await p.settle();
		await p.undo();
		expect(await p.read()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 25500 });
		expect(await p.collected()).toBe(25500);
		const [audit] = await testDb.select().from(auditLog).where(eq(auditLog.action, 'reservation.balance_settled_undo'));
		expect(audit.metadata).toMatchObject({ collected: 8500 });

		// Settled for good, then one more: the undo goes back to the four.
		await p.settle();
		await p.change(5);
		await p.settle();
		await p.undo();
		expect(await p.read()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 34000 });

		// Back to what was paid: one settlement again, and one undo for it.
		await p.change(4);
		await p.undo();
		expect(await p.read()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 0 });
	});

	it('an undo credits the gift card that paid the difference, not the one that had paid before', async () => {
		const p = await party(4);
		const first = await p.settleWithCard();
		expect(await first()).toBe(16000);
		await p.change(5);
		const [second] = await testDb
			.insert(giftCards)
			.values({ code: normaliseGiftCardCode(generateGiftCardCode()), initialAmount: 10000, balance: 10000, expiresAt: new Date('2199-01-01') })
			.returning();
		const { settleBalanceWithGiftCard } = await import('../../src/lib/server/services/balance');
		expect(await settleBalanceWithGiftCard({ ...p.atTheDoor, code: second.code })).toMatchObject({ ok: true, applied: 8500, settled: true });
		const left = async () => (await testDb.select().from(giftCards).where(eq(giftCards.id, second.id)))[0].balance;
		expect(await left()).toBe(1500);

		await p.undo();
		expect([await first(), await left()]).toEqual([16000, 10000]);
		expect((await p.read()).balanceSettledAt).toBeNull();

		// The same with the terminal: no card moves.
		await p.settle();
		await p.undo();
		expect([await first(), await left()]).toEqual([16000, 10000]);
		expect((await p.read()).balanceSettledAmount).toBe(0);

		// A smaller party gives back on the card used last first.
		await settleBalanceWithGiftCard({ ...p.atTheDoor, code: second.code });
		expect(await p.change(3)).toMatchObject({ ok: true, onSite: { giftCardCredit: 17000 } });
		expect([await first(), await left()]).toEqual([24500, 10000]);
	});

	it('settled with a gift card: the card is credited once, even when two people press at once', async () => {
		const p = await party(4);
		const cardBalance = await p.settleWithCard();
		expect(await cardBalance()).toBe(16000);

		const results = await Promise.all([p.change(2), p.change(2)]);
		expect(results.every((r) => r.ok)).toBe(true);
		expect(results.map((r) => (r.ok ? r.onSite.giftCardCredit : -1)).sort((a, b) => a - b)).toEqual([0, 17000]);
		expect(await cardBalance()).toBe(33000);
		const credits = (await testDb.select().from(giftCardLedger)).filter((line) => line.amount > 0);
		expect(credits).toMatchObject([{ amount: 17000, reason: 'door', reservationId: p.id }]);
		expect(await p.read()).toMatchObject({ balanceSettledAmount: 0, balanceAmount: 17000 });
		expect(await p.collected()).toBe(17000);
	});

	it('a gift card that cannot be credited refuses the change, and nothing moves', async () => {
		const p = await party(4);
		await p.settleWithCard(new Date(Date.now() - 2 * 86_400_000));
		expect(await p.change(2)).toEqual({ ok: false, error: expect.stringContaining('Carte expirée') });
		expect(await p.read()).toMatchObject({ quantity: 4, balanceAmount: 34000 });
		const [seating] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, p.seating.id));
		expect(seating.availableCapacity).toBe(8);
		expect(sendReservationModifiedEmailMock).not.toHaveBeenCalled();
	});
});

describe('changeGuests, whatever paid the Deposit', () => {
	/** 6 Guests at 25.00: 60.00 paid online, 90.00 on site. Down to 1, 35.00 is over-paid. */
	async function partyOfSix(means: Means) {
		const s = await seed();
		const { id } = await s.reservation({ locale: 'fr' });
		await testDb.update(reservations).set({ quantity: 6, totalAmount: 15000, depositAmount: 6000, balanceAmount: 9000 }).where(eq(reservations.id, id));
		await testDb.update(payments).set({ amount: 6000 }).where(eq(payments.reservationId, id));
		const paid = await payDepositBy(testDb, id, means);
		const change = async (quantity: number, refundAmount = 3500) =>
			(await svc()).changeGuests({ reservationId: id, quantity, refundAmount, actorId: s.actor.id });
		const read = async () => (await testDb.select().from(reservations).where(eq(reservations.id, id)))[0];
		const journal = async () => testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
		const alerts = async () => (await import('../../src/lib/server/services/money-alerts')).moneyAlerts();
		return { ...s, id, ...paid, change, read, journal, alerts };
	}
	const GIVEN = { 'bank card': [0, 3500], 'gift card': [3500, 0], both: [3000, 500] } as const;

	it.each(MEANS)('6, then 1, paid by %s: 35.00 go back, and everything agrees', async (means) => {
		const p = await partyOfSix(means);
		const [byGiftCard, byStripe] = GIVEN[means];

		const result = await p.change(1);
		expect(result).toMatchObject({ ok: true, refunded: 3500, owedOtherwise: 0 });
		if (result.ok) expect(partySizeChangedFr(result, 'admin').replace(/\s/g, ' ')).toBe('Nombre modifié : 1 personne. Reste à régler sur place : 0,00 € · 35,00 € remboursés');
		expect(await p.credited()).toBe(byGiftCard);
		expect(await p.refunded()).toBe(byStripe);
		expect(createRefundMock).toHaveBeenCalledTimes(byStripe ? 1 : 0);
		expect(await p.read()).toMatchObject({ quantity: 1, totalAmount: 2500, depositAmount: 2500, balanceAmount: 0 });
		expect(sendReservationModifiedEmailMock.mock.calls[0][0].partyChange).toEqual({
			quantity: 1, balanceDue: 0, currency: 'EUR', refundedAmount: 3500, ...(byGiftCard ? { giftCardAmount: byGiftCard } : {}),
		});
		expect(await p.journal()).toMatchObject([
			{ action: 'reservation.change_guests', metadata: { refundAmount: 3500, ...(byGiftCard ? { giftCardAmount: byGiftCard } : {}) } },
		]);
		expect(await p.alerts()).toEqual([]);
	});

	it.each(MEANS)('the amount chosen is respected, paid by %s', async (means) => {
		const p = await partyOfSix(means);
		expect(await p.change(1, 1000)).toMatchObject({ ok: true, refunded: 1000 });
		expect((await p.credited()) + (await p.refunded())).toBe(1000);
	});

	it('pressed twice, and by two people at once, the card is credited once', async () => {
		const p = await partyOfSix('gift card');
		const results = await Promise.all([p.change(1), p.change(1), p.change(1)]);
		await p.change(1);
		expect(results.map((r) => (r.ok ? r.refunded : -1)).sort((a, b) => a - b)).toEqual([0, 0, 3500]);
		expect(await p.credited()).toBe(3500);
	});

	it('two people who choose another number at once never give back more than what is over-paid', async () => {
		const p = await partyOfSix('gift card');
		await Promise.all([p.change(1), p.change(2)]);
		expect(await p.credited()).toBe(3500);
	});

	it.each([
		['cancelled', 'annulée'],
		['expired', 'expirée'],
	])('nobody promises the money of a card that was %s: it goes to À traiter', async (state, word) => {
		const p = await partyOfSix('gift card');
		await (state === 'cancelled' ? p.cancelCard() : p.expireCard());

		const result = await p.change(1);
		expect(result).toMatchObject({ ok: true, refunded: 0, owedOtherwise: 3500 });
		if (result.ok) expect(partySizeChangedFr(result, 'admin').replace(/\s/g, ' ')).toContain(`· Carte cadeau ${word} : 35,00 € à rendre autrement.`);
		expect(await p.credited()).toBe(0);
		expect(sendReservationModifiedEmailMock.mock.calls[0][0].partyChange).toEqual({ quantity: 1, balanceDue: 0, currency: 'EUR' });
		expect(await p.alerts()).toMatchObject([{ kind: 'gift_card_lost', reservationId: p.id, amount: 3500, currency: 'EUR' }]);

		// Once someone gives it back by hand, the app must not offer it again,
		// even when the card can be used again.
		await testDb.update(giftCards).set({ status: 'active', expiresAt: new Date('2199-01-01') });
		await p.change(3);
		expect(await p.change(1)).toMatchObject({ ok: true, refunded: 0, owedOtherwise: 0 });
		expect(await p.credited()).toBe(0);
	});

	it('Stripe gives back what it can when the gift card of a Deposit paid by both was cancelled', async () => {
		const p = await partyOfSix('both');
		await p.cancelCard();
		expect(await p.change(1)).toMatchObject({ ok: true, refunded: 3000, owedOtherwise: 500 });
		expect(await p.refunded()).toBe(3000);
		expect(await p.alerts()).toMatchObject([{ kind: 'gift_card_lost', amount: 500 }]);
	});

	it('a refund that Stripe refuses is still in À traiter, next to what the gift card could not take', async () => {
		const p = await partyOfSix('both');
		await p.cancelCard();
		createRefundMock.mockRejectedValueOnce(new Error('Stripe is down'));
		await p.change(1);
		expect(await p.alerts()).toMatchObject([
			{ kind: 'refund_failed', amount: 3000 },
			{ kind: 'gift_card_lost', amount: 500 },
		]);
	});
});

describe('changeGuests, when Stripe does not give the money back', () => {
	const refuses = () =>
		createRefundMock.mockRejectedValueOnce(Object.assign(new Error('Charge has been charged back.'), { type: 'StripeInvalidRequestError', code: 'charge_disputed' }));

	/** 4 Guests at 25.00, 50.00 of it paid online. Down to 1, 25.00 is over-paid. */
	async function smaller(means: Means = 'bank card') {
		const s = await seed();
		const { id } = await s.reservation({ locale: 'fr' });
		const paid = await payDepositBy(testDb, id, means);
		const change = async (quantity: number, refundAmount: number) =>
			(await svc()).changeGuests({ reservationId: id, quantity, refundAmount, actorId: s.actor.id });
		const read = async () => ({
			booking: (await testDb.select().from(reservations).where(eq(reservations.id, id)))[0],
			seats: (await testDb.select().from(eventSessions).where(eq(eventSessions.id, s.seating.id)))[0].availableCapacity,
			journal: await testDb.select().from(auditLog).where(eq(auditLog.entityId, id)),
			alerts: await (await import('../../src/lib/server/services/money-alerts')).moneyAlerts(),
			told: sendReservationModifiedEmailMock.mock.calls.at(-1)?.[0].partyChange,
		});
		return { ...s, id, ...paid, change, read };
	}
	const text = (result: Awaited<ReturnType<Awaited<ReturnType<typeof smaller>>['change']>>, reader: 'admin' | 'staff') =>
		result.ok ? partySizeChangedFr(result, reader).replace(/\s/g, ' ') : result.error;

	it('changes the number, promises nothing, and says who has to finish', async () => {
		const p = await smaller();
		refuses();
		const result = await p.change(1, 1500);
		expect(result).toMatchObject({ ok: true, quantity: 1, refunded: 0, missing: { amount: 1500, refused: true } });
		expect(text(result, 'admin')).toBe('Nombre modifié : 1 personne. Le remboursement de 15,00 € n’est pas passé : à refaire dans À traiter.');
		expect(text(result, 'staff')).toBe('Nombre modifié : 1 personne. Le remboursement de 15,00 € n’est pas passé : prévenez un administrateur.');

		const { booking, seats, journal, alerts, told } = await p.read();
		expect(booking).toMatchObject({ status: 'confirmed', quantity: 1, totalAmount: 2500, depositAmount: 2500, balanceAmount: 0 });
		expect(seats).toBe(9);
		expect(await p.refunded()).toBe(0);
		expect(told).toEqual({ quantity: 1, balanceDue: 0, currency: 'EUR' });
		expect(journal).toMatchObject([
			{ action: 'reservation.refund_failed', adminId: p.actor.id, metadata: { missing: 1500, reason: 'Charge has been charged back.' } },
			{ action: 'reservation.change_guests', adminId: p.actor.id, metadata: { missing: 1500 } },
		]);
		expect(journal[1].metadata).not.toHaveProperty('refundAmount');
		// 10.00 more is over-paid, but nobody chose to give it back.
		expect(alerts).toMatchObject([{ kind: 'refund_failed', amount: 1500, detail: 'Paiement contesté par le client auprès de sa banque' }]);
	});

	it('names what the gift card got when Stripe refuses the rest', async () => {
		const p = await smaller('both');
		await testDb.update(payments).set({ amount: 4000 }).where(eq(payments.reservationId, p.id));
		await testDb.update(giftCardLedger).set({ amount: -1000 }).where(eq(giftCardLedger.reservationId, p.id));
		await testDb.update(reservations).set({ giftCardAmount: 1000 }).where(eq(reservations.id, p.id));
		refuses();
		const result = await p.change(1, 2500);
		expect(text(result, 'admin')).toBe('Nombre modifié : 1 personne. 10,00 € remboursés. Le remboursement de 15,00 € n’est pas passé : à refaire dans À traiter.');
		const { told, journal } = await p.read();
		expect(told).toEqual({ quantity: 1, balanceDue: 0, currency: 'EUR', refundedAmount: 1000, giftCardAmount: 1000 });
		expect(journal.at(-1)).toMatchObject({ metadata: { refundAmount: 1000, giftCardAmount: 1000, missing: 1500 } });
	});

	it('when it does not answer, the same amount given back later does not leave twice', async () => {
		const p = await smaller();
		createRefundMock.mockRejectedValueOnce(Object.assign(new Error('Connection lost.'), { type: 'StripeConnectionError' }));
		const result = await p.change(1, 1500);
		expect(text(result, 'admin')).toBe('Nombre modifié : 1 personne. Stripe n’a pas répondu pour le remboursement de 15,00 € : à vérifier dans À traiter.');

		const { refundWithoutCancelling } = await import('../../src/lib/server/services/refunds');
		await refundWithoutCancelling({ reservationId: p.id, amount: 1500, refundableShown: 5000, actorId: p.actor.id });
		const keys = createRefundMock.mock.calls.map((call) => (call as unknown[])[2]);
		expect(keys).toHaveLength(2);
		expect(keys[1]).toEqual(keys[0]);
		expect(await p.refunded()).toBe(1500);
		expect((await p.read()).alerts).toEqual([]);
	});

	it('keeps what is still owed when a smaller amount is given back', async () => {
		const p = await smaller();
		refuses();
		await p.change(1, 1500);
		const { refundWithoutCancelling } = await import('../../src/lib/server/services/refunds');
		await refundWithoutCancelling({ reservationId: p.id, amount: 1000, refundableShown: 5000, actorId: p.actor.id });
		expect(await p.refunded()).toBe(1000);
		expect((await p.read()).alerts).toMatchObject([{ kind: 'refund_failed', amount: 500 }]);
	});
});

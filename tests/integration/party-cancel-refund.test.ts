// @vitest-environment node
/**
 * Issue 041 — cancel a party's Reservation or refund part of what was
 * paid, from the Staff portal: the `cancel_refund` permission, the current
 * Day of this Event, the refund amounts, and the refund figures each
 * party card shows. A refund leaves the Reservation as it is, and is never
 * paid twice.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	auditLog,
	eventDays,
	eventServices,
	eventSessions,
	events,
	giftCardLedger,
	giftCards,
	payments,
	reservations,
	users,
} from '../../src/lib/server/db/schema';
import { formatCurrency } from '../../src/lib/utils/currency';
import { backOnDoorCardFr, owedOtherwiseFr } from '../../src/lib/utils/deposit-refund';
import { generateGiftCardCode, normaliseGiftCardCode } from '../../src/lib/utils/gift-card';
import { dayOf } from '../../src/lib/utils/event-time';
import { staffAccess, type StaffWho } from '../../src/lib/staff/access';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';
import { MEANS, payDepositBy } from '../fixtures/deposits';

const testDb = getTestDatabase();

/**
 * Stripe as it really answers: the same key gets the same answer for a day, a refusal
 * included, and the money leaves once for each key.
 */
const bank = vi.hoisted(() => ({
	answers: new Map<string, { id: string; amount: number } | Error>(),
	/** What it answers to the requests that it does not know, instead of a refund. */
	refusal: null as Error | null,
	/** The money leaves, but the answer never comes back to the app. */
	losesAnswers: false,
	/** It answers once this many requests have come: they are really there at the same moment. */
	waitsFor: 1,
	asked: 0,
}));
/** What really left, in cents. */
const left = () => [...bank.answers.values()].reduce((sum, answer) => sum + (answer instanceof Error ? 0 : answer.amount), 0);
const stripeError = (type: string, message: string) => Object.assign(new Error(message), { type });

vi.mock('../../src/lib/server/services/stripe', () => ({
	createCheckoutSession: vi.fn(),
	cancelCheckoutSession: vi.fn().mockResolvedValue(undefined),
	createRefund: vi.fn(async (_paymentIntentId: string, amount: number, { idempotencyKey }: { idempotencyKey: string }) => {
		bank.asked += 1;
		while (bank.asked < bank.waitsFor) await new Promise((soon) => setTimeout(soon, 5));
		const known = bank.answers.get(idempotencyKey);
		const answer = known ?? bank.refusal ?? { id: `re_${bank.answers.size}`, amount };
		bank.answers.set(idempotencyKey, answer);
		if (answer instanceof Error) throw answer;
		if (bank.losesAnswers) throw stripeError('StripeConnectionError', 'An error occurred with our connection to Stripe.');
		return answer;
	}),
}));

const notifications = vi.hoisted(() => ({
	sendRefundEmail: vi.fn().mockResolvedValue(undefined),
	sendCancellationEmail: vi.fn().mockResolvedValue(undefined),
	sendReservationModifiedEmail: vi.fn().mockResolvedValue(undefined),
	sendRefundSMS: vi.fn().mockResolvedValue(undefined),
	sendCancellationSMS: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/email', () => ({
	sendRefundEmail: notifications.sendRefundEmail,
	sendCancellationEmail: notifications.sendCancellationEmail,
	sendReservationModifiedEmail: notifications.sendReservationModifiedEmail,
}));

vi.mock('../../src/lib/server/services/sms', () => ({
	sendRefundSMS: notifications.sendRefundSMS,
	sendCancellationSMS: notifications.sendCancellationSMS,
}));

vi.mock('../../src/lib/server/services/waitlist', () => ({
	notifyWaitlist: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
		RESERVATION_EXPIRY_MINUTES: 15,
		STRIPE_SECRET_KEY: 'sk_test_fake',
		STRIPE_WEBHOOK_SECRET: 'whsec_test_fake',
	},
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

type Service = typeof import('../../src/lib/server/services/party-cancel-refund');
type Stripe = typeof import('../../src/lib/server/services/stripe');
let service: Service;
let dayGuestList: typeof import('../../src/lib/server/services/day-guest-list');
let stripe: Stripe;
let waitlist: typeof import('../../src/lib/server/services/waitlist');
let moneyAlerts: typeof import('../../src/lib/server/services/money-alerts').moneyAlerts;
let handleRefund: typeof import('../../src/lib/server/services/payments').handleRefund;

const ZONE = 'Europe/Paris';
const NOW = new Date('2026-06-06T12:00:00+02:00'); // un samedi, pendant le Jour

/** Who holds cancel_refund, as a Staff assignment or an Admin. */
const WITH_PERMISSION: StaffWho = {
	kind: 'assignment',
	rolePermissions: ['cancel_refund'],
};
const WITHOUT_PERMISSION: StaffWho = { kind: 'assignment', rolePermissions: ['settle_balance'] };
const ADMIN: StaffWho = { kind: 'admin' };

beforeEach(async () => {
	await setupTestDatabase();
	vi.clearAllMocks();
	bank.answers.clear();
	bank.refusal = null;
	bank.losesAnswers = false;
	bank.waitsFor = 1;
	bank.asked = 0;
	if (!service) {
		service = await import('../../src/lib/server/services/party-cancel-refund');
		dayGuestList = await import('../../src/lib/server/services/day-guest-list');
		stripe = await import('../../src/lib/server/services/stripe');
		waitlist = await import('../../src/lib/server/services/waitlist');
		({ moneyAlerts } = await import('../../src/lib/server/services/money-alerts'));
		({ handleRefund } = await import('../../src/lib/server/services/payments'));
	}
});

afterAll(async () => {
	await closeTestDatabase();
});

async function seed() {
	const today = dayOf(NOW, ZONE);
	const tomorrow = dayOf(new Date(NOW.getTime() + 24 * 3600 * 1000), ZONE);
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${today}T12:00:00Z`),
			endDate: new Date(`${tomorrow}T22:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const [day] = await testDb.insert(eventDays).values({ eventId: event.id, date: today }).returning();
	const [otherDay] = await testDb
		.insert(eventDays)
		.values({ eventId: event.id, date: tomorrow })
		.returning();
	const [dinner] = await testDb
		.insert(eventServices)
		.values({ dayId: day.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [dinnerTomorrow] = await testDb
		.insert(eventServices)
		.values({ dayId: otherDay.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: dinner.id,
			startTime: new Date(`${today}T19:00:00Z`),
			endTime: new Date(`${today}T21:00:00Z`),
			totalCapacity: 20,
			availableCapacity: 20,
		})
		.returning();
	const [seatingTomorrow] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: dinnerTomorrow.id,
			startTime: new Date(`${tomorrow}T19:00:00Z`),
			endTime: new Date(`${tomorrow}T21:00:00Z`),
			totalCapacity: 20,
			availableCapacity: 20,
		})
		.returning();

	async function reservation(sessionId: string, name: string, paidOnline?: number, refunded = 0) {
		const [reservation] = await testDb
			.insert(reservations)
			.values({
				eventSessionId: sessionId,
				guestName: name,
				guestEmail: `${name.toLowerCase()}@example.com`,
				quantity: 2,
				status: 'confirmed',
				totalAmount: 5000,
				depositAmount: paidOnline ?? 0,
				balanceAmount: paidOnline === undefined ? 5000 : 5000 - (paidOnline ?? 0),
				currency: 'EUR',
				accessToken: `tok_${crypto.randomUUID()}`,
				expiresAt: new Date(NOW.getTime() - 3600_000),
			})
			.returning();
		if (paidOnline !== undefined) {
			const [payment] = await testDb
				.insert(payments)
				.values({
					reservationId: reservation.id,
					stripePaymentIntentId: `pi_${reservation.id}`,
					idempotencyKey: `ik_${reservation.id}`,
					amount: paidOnline,
					refundedAmount: refunded,
					status: refunded > 0 ? 'partially_refunded' : 'succeeded',
					currency: 'EUR',
				})
				.returning();
			await testDb
				.update(reservations)
				.set({ paymentId: payment.id })
				.where(eq(reservations.id, reservation.id));
		}
		return reservation;
	}

	const alice = await reservation(seating.id, 'Alice', 4000);
	const [alicePayment] = await testDb.select().from(payments).where(eq(payments.reservationId, alice.id));
	const bobTomorrow = await reservation(seatingTomorrow.id, 'Bob', 3000);
	const walkIn = await reservation(seating.id, 'Walkin'); // rien payé en ligne

	// Une réservation d'un autre événement, le même Jour.
	const [otherEvent] = await testDb
		.insert(events)
		.values({
			titleEn: 'Other',
			titleFr: 'Autre',
			startDate: new Date(`${today}T12:00:00Z`),
			endDate: new Date(`${today}T22:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const [otherEventDay] = await testDb
		.insert(eventDays)
		.values({ eventId: otherEvent.id, date: today })
		.returning();
	const [otherService] = await testDb
		.insert(eventServices)
		.values({ dayId: otherEventDay.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [otherSeating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: otherEvent.id,
			serviceId: otherService.id,
			startTime: new Date(`${today}T20:00:00Z`),
			endTime: new Date(`${today}T22:00:00Z`),
		})
		.returning();
	const carole = await reservation(otherSeating.id, 'Carole', 2000);

	const [actor] = await testDb
		.insert(users)
		.values({
			email: `actor-${crypto.randomUUID()}@example.com`,
			firstName: 'Jean',
			lastName: 'Porte',
			passwordHash: 'x',
			role: 'staff',
		})
		.returning();

	return { event, seating, alice, alicePayment, bobTomorrow, walkIn, carole, actor, dates: [today, tomorrow] };
}

function accessFor(who: StaffWho, dates: string[]) {
	return staffAccess(who, dates, ZONE, NOW);
}

describe('cancelParty', () => {
	it('cancels with the confirmed amount and refunds through Stripe', async () => {
		const { event, alice, actor, dates } = await seed();
		const result = await service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates),
			eventId: event.id,
			reservationId: alice.id,
			cancelledBy: 'guest',
			amount: 2000,
			actorId: actor.id,
			now: NOW,
		});
		expect(result.ok).toBe(true);
		const [row] = await testDb
			.select({ status: reservations.status })
			.from(reservations)
			.where(eq(reservations.id, alice.id));
		expect(row.status).toBe('cancelled');
		expect(stripe.createRefund).toHaveBeenCalledWith('pi_' + alice.id, 2000, expect.anything());
		const [log] = await testDb
			.select()
			.from(auditLog)
			.where(eq(auditLog.entityId, alice.id));
		expect(log.action).toBe('reservation.cancel');
		expect(log.adminId).toBe(actor.id);
	});

	it('cancels as Germinal with the whole refundable amount', async () => {
		const { event, alice, actor, dates } = await seed();
		const result = await service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates),
			eventId: event.id,
			reservationId: alice.id,
			cancelledBy: 'germinal',
			actorId: actor.id,
			now: NOW,
		});
		expect(result.ok).toBe(true);
		expect(result.ok && result.message).toContain('40');
		expect(stripe.createRefund).toHaveBeenCalledWith('pi_' + alice.id, 4000, expect.anything());
	});

	it('cancels a walk-in without refunding anything', async () => {
		const { event, walkIn, actor, dates } = await seed();
		const result = await service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates),
			eventId: event.id,
			reservationId: walkIn.id,
			cancelledBy: 'guest',
			amount: 0,
			actorId: actor.id,
			now: NOW,
		});
		expect(result).toEqual({ ok: true, message: 'Réservation annulée, sans remboursement' });
		expect(stripe.createRefund).not.toHaveBeenCalled();
	});

	it('refuses without the permission, even for an Admin-less Staff member', async () => {
		const { event, alice, actor, dates } = await seed();
		for (const who of [WITHOUT_PERMISSION]) {
			const result = await service.cancelParty({
				access: accessFor(who, dates),
				eventId: event.id,
				reservationId: alice.id,
				cancelledBy: 'guest',
				amount: 0,
				actorId: actor.id,
				now: NOW,
			});
			expect(result).toEqual({ ok: false, error: expect.stringContaining('permission') });
		}
	});

	it('refuses another Day’s Reservation, even for an Admin', async () => {
		const { event, bobTomorrow, actor, dates } = await seed();
		const result = await service.cancelParty({
			access: accessFor(ADMIN, dates),
			eventId: event.id,
			reservationId: bobTomorrow.id,
			cancelledBy: 'guest',
			amount: 0,
			actorId: actor.id,
			now: NOW,
		});
		expect(result).toEqual({ ok: false, error: "Cette réservation n'est pas pour le jour en cours." });
	});

	it('refuses another Event’s Reservation', async () => {
		const { event, carole, actor, dates } = await seed();
		const result = await service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates),
			eventId: event.id,
			reservationId: carole.id,
			cancelledBy: 'guest',
			amount: 0,
			actorId: actor.id,
			now: NOW,
		});
		expect(result).toEqual({ ok: false, error: "Cette réservation n'est pas pour le jour en cours." });
	});

	it('refuses an amount above the refundable remainder', async () => {
		const { event, alice, actor, dates } = await seed();
		const result = await service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates),
			eventId: event.id,
			reservationId: alice.id,
			cancelledBy: 'guest',
			amount: 4001,
			actorId: actor.id,
			now: NOW,
		});
		expect(result).toEqual({ ok: false, error: 'Le montant à rembourser dépasse le montant remboursable' });
	});
});

/** An amount as people read it: « 15,00 € ». */
const euros = (cents: number) => formatCurrency(cents, 'EUR', 'fr-FR');

describe('refundParty', () => {
	type Seeded = Awaited<ReturnType<typeof seed>>;

	/** Gives money back to Alice, who paid 40 € online and owes 10 € at the table. */
	const giveBack = (seeded: Seeded, amount: number, options: Partial<Parameters<Service['refundParty']>[0]> = {}) =>
		service.refundParty({
			access: accessFor(WITH_PERMISSION, seeded.dates),
			eventId: seeded.event.id,
			reservationId: seeded.alice.id,
			amount,
			refundableShown: 4000,
			actorId: seeded.actor.id,
			now: NOW,
			...options,
		});
	async function stateOf({ alice, seating }: Seeded) {
		const [booking] = await testDb.select().from(reservations).where(eq(reservations.id, alice.id));
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, alice.id));
		const [room] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, seating.id));
		return { booking, payment, room };
	}
	const journalOf = ({ alice }: Seeded) => testDb.select().from(auditLog).where(eq(auditLog.entityId, alice.id));
	/** What Alice paid with a gift card, the rest with her bank card. */
	async function paidByGiftCard({ alice }: Seeded, share: number, rest: number) {
		const [card] = await testDb
			.insert(giftCards)
			.values({ code: 'GERM-AAAA-BBBB', initialAmount: 10000, balance: 10000 - share, expiresAt: new Date('2027-06-06') })
			.returning();
		await testDb.insert(giftCardLedger).values({ giftCardId: card.id, amount: -share, reason: 'booking', reservationId: alice.id });
		await testDb.update(reservations).set({ giftCardAmount: share, ...(rest ? {} : { paymentId: null }) }).where(eq(reservations.id, alice.id));
		if (rest) await testDb.update(payments).set({ amount: rest }).where(eq(payments.reservationId, alice.id));
		else await testDb.delete(payments).where(eq(payments.reservationId, alice.id));
		return async () => (await testDb.select().from(giftCards).where(eq(giftCards.id, card.id)))[0].balance;
	}

	it('gives a part back and leaves the booking as it is', async () => {
		const seeded = await seed();
		// Full, with people waiting: the seats of a cancelled booking would be offered to them.
		await testDb.update(eventSessions).set({ totalCapacity: 4, availableCapacity: 0, allowWaitlist: true }).where(eq(eventSessions.id, seeded.seating.id));
		const before = await stateOf(seeded);

		expect(await giveBack(seeded, 1500)).toEqual({ ok: true, message: `${euros(1500)} remboursés. La réservation reste valable.` });

		const after = await stateOf(seeded);
		expect(after.booking).toEqual(before.booking);
		expect(after.room).toEqual(before.room);
		expect(waitlist.notifyWaitlist).not.toHaveBeenCalled();
		expect(after.payment).toMatchObject({ refundedAmount: 1500, status: 'partially_refunded', lastError: null });
		expect(stripe.createRefund).toHaveBeenCalledExactlyOnceWith(`pi_${seeded.alice.id}`, 1500, expect.anything());
		expect(await journalOf(seeded)).toMatchObject([{ action: 'reservation.refund', adminId: seeded.actor.id, metadata: { amount: 1500 } }]);
	});

	it('tells the guest that the booking stays, by email and by text', async () => {
		const seeded = await seed();
		await testDb.update(reservations).set({ guestPhone: '+33612345678', notificationPreference: 'both', locale: 'fr' }).where(eq(reservations.id, seeded.alice.id));
		await giveBack(seeded, 1500);

		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({
			guestEmail: 'alice@example.com', eventTitle: 'Dîner', amount: 1500, currency: 'EUR', isPartialRefund: true, reservationState: 'valid', locale: 'fr',
		});
		expect(notifications.sendRefundSMS).toHaveBeenCalledOnce();
		expect(notifications.sendRefundSMS.mock.calls[0][0]).toMatchObject({ phone: '+33612345678', amount: 1500, reservationState: 'valid', locale: 'fr' });
		expect(notifications.sendCancellationEmail).not.toHaveBeenCalled();
	});

	it('says nothing of the booking once the evening is over', async () => {
		const seeded = await seed();
		await giveBack(seeded, 1500, { now: new Date(seeded.seating.endTime.getTime() + 60_000) });
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 1500, reservationState: 'unmentioned' });
	});

	it('can give everything back, and the booking still stands', async () => {
		const seeded = await seed();
		expect((await giveBack(seeded, 4000)).ok).toBe(true);
		const { booking, payment } = await stateOf(seeded);
		expect(booking).toMatchObject({ status: 'confirmed', quantity: 2, balanceAmount: 1000 });
		expect(payment).toMatchObject({ refundedAmount: 4000, status: 'refunded' });
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 4000, isPartialRefund: false, reservationState: 'valid' });
	});

	describe('is not paid twice', () => {
		it('when it is sent again because its answer never came', async () => {
			const seeded = await seed();
			await giveBack(seeded, 1500);
			expect(await giveBack(seeded, 1500)).toEqual({ ok: true, message: `Ce remboursement de ${euros(1500)} était déjà fait. La réservation reste valable.` });

			expect(left()).toBe(1500);
			expect((await stateOf(seeded)).payment.refundedAmount).toBe(1500);
			expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
			expect(await journalOf(seeded)).toHaveLength(1);
		});

		it('when two people send it at the same moment', async () => {
			const seeded = await seed();
			bank.waitsFor = 2;
			const answers = await Promise.all([giveBack(seeded, 1500), giveBack(seeded, 1500)]);
			expect(answers.map((answer) => answer.ok)).toEqual([true, true]);

			expect(left()).toBe(1500);
			expect((await stateOf(seeded)).payment.refundedAmount).toBe(1500);
			expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
			expect(await journalOf(seeded)).toHaveLength(1);
		});

		it('when the app stopped before it could write it down', async () => {
			const seeded = await seed();
			await giveBack(seeded, 1500);
			await testDb.update(payments).set({ refundedAmount: 0, status: 'succeeded' }).where(eq(payments.reservationId, seeded.alice.id));
			// Stripe reports its refunds by itself, but this phone is faster.
			await testDb.update(payments).set({ updatedAt: seeded.alicePayment.updatedAt }).where(eq(payments.reservationId, seeded.alice.id));
			expect((await giveBack(seeded, 1500)).ok).toBe(true);

			expect(left()).toBe(1500);
			expect((await stateOf(seeded)).payment.refundedAmount).toBe(1500);
		});

		it('when Stripe does not answer, and it is sent again', async () => {
			const seeded = await seed();
			bank.losesAnswers = true;
			expect(await giveBack(seeded, 1500)).toEqual({
				ok: false,
				error: 'Stripe n’a pas répondu. Réessayez avec le même montant : il ne partira pas deux fois.',
			});
			// Nobody knows yet: it waits in À traiter, and the guest is not told.
			expect((await stateOf(seeded)).payment).toMatchObject({ refundedAmount: 0, status: 'succeeded' });
			expect(await moneyAlerts(NOW)).toMatchObject([{ kind: 'refund_failed', amount: 1500, unanswered: true }]);
			expect(notifications.sendRefundEmail).not.toHaveBeenCalled();

			bank.losesAnswers = false;
			expect((await giveBack(seeded, 1500)).ok).toBe(true);
			expect(left()).toBe(1500);
			expect((await stateOf(seeded)).payment.refundedAmount).toBe(1500);
			expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		});

		it('when only the gift card got its share, and what is missing is sent again', async () => {
			const seeded = await seed();
			const balance = await paidByGiftCard(seeded, 1000, 3000);
			bank.losesAnswers = true;
			expect(await giveBack(seeded, 1500)).toEqual({
				ok: false,
				error: `${euros(1000)} sont rendus sur la carte cadeau. Stripe n’a pas répondu pour ${euros(500)} : réessayez.`,
				refundable: 3000,
				missing: 500,
			});

			// The sheet shows what is left, and has typed what is missing.
			bank.losesAnswers = false;
			expect((await giveBack(seeded, 500, { refundableShown: 3000 })).ok).toBe(true);
			expect(left()).toBe(500);
			expect(await balance()).toBe(10000);
		});
	});

	it('tells the guest once, even when Stripe reports the refund before the app has written it down', async () => {
		const seeded = await seed();
		const report = { payment_intent: `pi_${seeded.alice.id}`, amount: 4000, amount_refunded: 1500 };
		vi.mocked(stripe.createRefund).mockImplementationOnce(async (_id, amount) => {
			await handleRefund(report as never);
			return { id: 're_1', amount: amount! } as never;
		});
		expect((await giveBack(seeded, 1500)).ok).toBe(true);
		expect((await stateOf(seeded)).payment.refundedAmount).toBe(1500);
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
	});

	it('says what was given back since the sheet was opened, instead of adding to it', async () => {
		const seeded = await seed();
		await giveBack(seeded, 1000);
		expect(await giveBack(seeded, 1500)).toEqual({
			ok: false,
			error: `${euros(1000)} viennent d’être remboursés. Il reste ${euros(3000)} : vérifiez avant de recommencer.`,
			refundable: 3000,
		});
		expect(left()).toBe(1000);

		// The sheet now shows what is left: the person decides again.
		expect((await giveBack(seeded, 1500, { refundableShown: 3000 })).ok).toBe(true);
		expect(left()).toBe(2500);
	});

	it('says that nothing is left when everything was given back since', async () => {
		const seeded = await seed();
		await giveBack(seeded, 4000);
		expect(await giveBack(seeded, 1500)).toEqual({
			ok: false,
			error: `${euros(4000)} viennent d’être remboursés. Il ne reste rien à rembourser.`,
			refundable: 0,
		});
		expect(left()).toBe(4000);
	});

	it('refuses a booking that a colleague has just cancelled', async () => {
		const seeded = await seed();
		await testDb.update(reservations).set({ status: 'cancelled' }).where(eq(reservations.id, seeded.alice.id));
		expect(await giveBack(seeded, 1500)).toEqual({ ok: false, error: 'Cette réservation est déjà annulée.' });
		expect(left()).toBe(0);
	});

	it.each([
		['more than what is left', 4001, `Le maximum est de ${euros(4000)}.`],
		['nothing', 0, 'Indiquez le montant à rembourser.'],
		['less than nothing', -500, 'Indiquez le montant à rembourser.'],
		['a part of a cent', 1500.5, 'Indiquez le montant à rembourser.'],
	])('refuses %s', async (_what, amount, error) => {
		const seeded = await seed();
		expect(await giveBack(seeded, amount)).toEqual({ ok: false, error });
		expect(stripe.createRefund).not.toHaveBeenCalled();
	});

	it('refuses without the permission and for another Day', async () => {
		const seeded = await seed();
		expect(await giveBack(seeded, 100, { access: accessFor(WITHOUT_PERMISSION, seeded.dates) })).toEqual({ ok: false, error: expect.stringContaining('permission') });
		expect(await giveBack(seeded, 100, { access: accessFor(ADMIN, seeded.dates), reservationId: seeded.bobTomorrow.id })).toEqual({
			ok: false,
			error: "Cette réservation n'est pas pour le jour en cours.",
		});
		expect(left()).toBe(0);
	});

	describe('when Stripe refuses', () => {
		beforeEach(() => {
			bank.refusal = stripeError('StripeInvalidRequestError', 'This charge has been charged back; cannot issue a refund.');
		});
		const REFUSED = 'Stripe a refusé le remboursement. Rien n’a été rendu : prévenez un administrateur.';

		it('says that nothing was given back, tells nobody, and writes the attempt in the Journal', async () => {
			const seeded = await seed();
			expect(await giveBack(seeded, 1500)).toEqual({ ok: false, error: REFUSED });
			const { booking, payment } = await stateOf(seeded);
			expect(booking.status).toBe('confirmed');
			expect(payment).toMatchObject({ refundedAmount: 0, status: 'succeeded' });
			expect(await moneyAlerts(NOW)).toMatchObject([
				{ kind: 'refund_failed', amount: 1500, detail: 'Paiement contesté par le client auprès de sa banque', unanswered: false },
			]);
			expect(notifications.sendRefundEmail).not.toHaveBeenCalled();
			expect(await journalOf(seeded)).toMatchObject([{
				action: 'reservation.refund_failed',
				adminId: seeded.actor.id,
				metadata: { missing: 1500, reason: 'This charge has been charged back; cannot issue a refund.' },
			}]);
		});

		it('really asks again the next time, instead of getting the same refusal for a day', async () => {
			const seeded = await seed();
			await giveBack(seeded, 1500);
			bank.refusal = null;
			expect((await giveBack(seeded, 1500)).ok).toBe(true);
			expect(left()).toBe(1500);
		});

		it('says what went back on the gift card, and what did not', async () => {
			const seeded = await seed();
			const balance = await paidByGiftCard(seeded, 1000, 3000);
			expect(await giveBack(seeded, 1500)).toEqual({
				ok: false,
				error: `${euros(1000)} sont rendus sur la carte cadeau. Stripe a refusé ${euros(500)} : prévenez un administrateur.`,
				refundable: 3000,
				missing: 500,
			});
			expect(await balance()).toBe(10000);
			expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
			expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 1000, reservationState: 'valid' });
			expect(await journalOf(seeded)).toMatchObject([
				{ action: 'reservation.refund_failed', metadata: { missing: 500 } },
				{ action: 'reservation.refund', metadata: { amount: 1000, giftCardAmount: 1000 } },
			]);
		});
	});

	describe('for a deposit paid with a gift card', () => {
		it('gives back the amount asked for, and not the whole card', async () => {
			const seeded = await seed();
			const balance = await paidByGiftCard(seeded, 4000, 0);
			expect((await giveBack(seeded, 1500)).ok).toBe(true);
			expect(await balance()).toBe(7500);
			expect(stripe.createRefund).not.toHaveBeenCalled();
			expect((await testDb.select().from(reservations).where(eq(reservations.id, seeded.alice.id)))[0].status).toBe('confirmed');
			expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 1500, isPartialRefund: true, reservationState: 'valid' });
		});

		it('is not credited twice, sent again or at the same moment', async () => {
			const seeded = await seed();
			const balance = await paidByGiftCard(seeded, 4000, 0);
			await Promise.all([giveBack(seeded, 1500), giveBack(seeded, 1500)]);
			await giveBack(seeded, 1500);
			expect(await balance()).toBe(7500);
			expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		});

		it('fills the gift card first, then the bank card', async () => {
			const seeded = await seed();
			const balance = await paidByGiftCard(seeded, 1000, 3000);
			expect((await giveBack(seeded, 1500)).ok).toBe(true);
			expect(await balance()).toBe(10000);
			expect(left()).toBe(500);
			expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
			expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 1500 });
			expect(await journalOf(seeded)).toMatchObject([{ action: 'reservation.refund', metadata: { amount: 1500, giftCardAmount: 1000 } }]);
		});

		it('says so when the card can no longer receive it', async () => {
			const seeded = await seed();
			await paidByGiftCard(seeded, 4000, 0);
			await testDb.update(giftCards).set({ status: 'cancelled' });
			const owed = `Carte cadeau annulée : ${euros(1500)} à rendre autrement.`;
			expect(await giveBack(seeded, 1500)).toEqual({ ok: true, message: `${owed} La réservation reste valable.` });
			expect(notifications.sendRefundEmail).not.toHaveBeenCalled();
			expect(await moneyAlerts(NOW)).toMatchObject([{ kind: 'gift_card_lost', amount: 1500, detail: owed }]);

			// Asked again after a lost answer: neither done twice, nor called done.
			expect(await giveBack(seeded, 1500)).toEqual({
				ok: true,
				message: `Ce remboursement de ${euros(1500)} était déjà enregistré. ${owed} La réservation reste valable.`,
			});
			expect(await moneyAlerts(NOW)).toMatchObject([{ amount: 1500 }]);
		});

		it('gives back what the bank card can, and says what is missing, when the gift card can no longer receive its share', async () => {
			const seeded = await seed();
			await paidByGiftCard(seeded, 1000, 3000);
			await testDb.update(giftCards).set({ status: 'cancelled' });
			expect(await giveBack(seeded, 4000)).toEqual({
				ok: true,
				message: `${euros(3000)} remboursés. Carte cadeau annulée : ${euros(1000)} à rendre autrement. La réservation reste valable.`,
			});
			expect(left()).toBe(3000);
			expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 3000, isPartialRefund: true });
			expect(await journalOf(seeded)).toMatchObject([
				{ action: 'reservation.refund_failed', adminId: seeded.actor.id, metadata: { amount: 0, owedOtherwise: 1000 } },
				{ action: 'reservation.refund', metadata: { amount: 3000 } },
			]);
		});
	});

	describe('and « À traiter »', () => {
		const alerts = async () => (await moneyAlerts(NOW)).map((alert) => alert.kind);

		it('does not ask to cancel a booking whose money was given back on purpose', async () => {
			const seeded = await seed();
			await giveBack(seeded, 1500);
			await giveBack(seeded, 2500, { refundableShown: 2500 });
			expect((await stateOf(seeded)).payment.status).toBe('refunded');
			expect(await alerts()).toEqual([]);
		});

		it('counts what was given back for guests who do not come', async () => {
			const seeded = await seed();
			const { changeGuests } = await import('../../src/lib/server/services/party-size');
			await changeGuests({ reservationId: seeded.alice.id, quantity: 1, refundAmount: 1500, allowOverPay: true, actorId: seeded.actor.id, now: NOW });
			await giveBack(seeded, 2500, { refundableShown: 2500 });
			expect((await stateOf(seeded)).payment.status).toBe('refunded');
			expect(await alerts()).toEqual([]);
		});

		it('counts what Stripe gave back when the gift card could not take the rest', async () => {
			const seeded = await seed();
			await paidByGiftCard(seeded, 1000, 3000);
			await testDb.update(giftCards).set({ status: 'cancelled' });
			await giveBack(seeded, 4000);
			expect((await stateOf(seeded)).payment.status).toBe('refunded');
			expect(await alerts()).toEqual(['gift_card_lost']);
		});

		it('still asks when the rest was given back by hand in Stripe', async () => {
			const seeded = await seed();
			await giveBack(seeded, 1500);
			await handleRefund({ payment_intent: `pi_${seeded.alice.id}`, amount: 4000, amount_refunded: 4000 } as never);
			expect(await alerts()).toEqual(['refunded_but_active']);
		});

		it('counts what a gift card received apart from what Stripe gave back', async () => {
			const seeded = await seed();
			await paidByGiftCard(seeded, 2500, 1500);
			await giveBack(seeded, 2500);
			await handleRefund({ payment_intent: `pi_${seeded.alice.id}`, amount: 1500, amount_refunded: 1500 } as never);
			expect(await alerts()).toEqual(['refunded_but_active']);
		});
	});
});

describe('« Rembourser », as the staff app sends it', () => {
	beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: NOW }));
	afterEach(() => void vi.useRealTimers());

	/** Sends the sheet for Alice, who paid 40 € online. */
	async function send({ event, alice, actor }: Awaited<ReturnType<typeof seed>>, fields: Record<string, string>) {
		const { actions } = await import('../../src/routes/(staff)/staff/events/[id]/+page.server');
		const body = new URLSearchParams({ reservationId: alice.id, ...fields });
		return actions.refundReservation({
			request: new Request(`http://x/staff/events/${event.id}`, { method: 'POST', body }),
			locals: { user: { id: actor.id, role: 'admin' } },
			params: { id: event.id },
		} as never) as Promise<{ status?: number; data?: Record<string, unknown>; message?: string }>;
	}

	it('takes the amount in euros, with a comma', async () => {
		const seeded = await seed();
		expect(await send(seeded, { amount: '15,50', refundableShown: '4000' })).toEqual({
			refundReservation: true,
			reservationId: seeded.alice.id,
			message: `${euros(1550)} remboursés. La réservation reste valable.`,
		});
		expect(left()).toBe(1550);
	});

	it.each([
		['an empty amount, instead of giving everything back', { amount: '', refundableShown: '4000' }, 'Indiquez le montant à rembourser.'],
		['what is not an amount', { amount: 'dix', refundableShown: '4000' }, 'Écrivez un montant, par exemple 72,50.'],
		['a page opened before the update, which does not say what it showed', { amount: '15' }, 'Cette page n’est plus à jour. Rechargez-la avant de rembourser.'],
	])('refuses %s', async (_what, fields, error) => {
		const seeded = await seed();
		expect(await send(seeded, fields as Record<string, string>)).toMatchObject({ status: 400, data: { error, reservationId: seeded.alice.id } });
		expect(left()).toBe(0);
	});

	it('gives the sheet what is left, when it is no longer what it showed', async () => {
		const seeded = await seed();
		await send(seeded, { amount: '10', refundableShown: '4000' });
		expect(await send(seeded, { amount: '15', refundableShown: '4000' })).toMatchObject({
			status: 422,
			data: { error: expect.stringContaining('viennent d’être remboursés'), refundable: 3000, reservationId: seeded.alice.id },
		});
	});
});

describe('withRefundInfo', () => {
	it('fills what was paid online, the refundable remainder and the policy’s suggestion', async () => {
		const { event, dates } = await seed();
		const access = accessFor(WITH_PERMISSION, dates);
		const dayGuestList = await import('../../src/lib/server/services/day-guest-list');
		const list = (await dayGuestList.getDayGuestList(access, event.id))!;
		expect(list).not.toBeNull();
		const annotated = await service.withRefundInfo(access, event.id, list, NOW);
		const alice = annotated.seatings.flatMap((s) => s.parties).find((p) => p.guestName === 'Alice')!;
		expect(alice.paidOnline).toBe(4000);
		expect(alice.refundable).toBe(4000);
		expect(alice.suggestedRefund).not.toBeNull();
		const walkIn = annotated.seatings.flatMap((s) => s.parties).find((p) => p.guestName === 'Walkin')!;
		expect(walkIn.paidOnline).toBe(0);
		expect(walkIn.refundable).toBe(0);
	});

	it.each(MEANS)('reads and cancels the same Deposit paid by %s', async (means) => {
		const { event, alice, actor, dates } = await seed();
		const paid = await payDepositBy(testDb, alice.id, means);
		const access = accessFor(WITH_PERMISSION, dates);
		const { getDayGuestList } = await import('../../src/lib/server/services/day-guest-list');
		const list = await service.withRefundInfo(access, event.id, (await getDayGuestList(access, event.id))!, NOW);
		expect(list.seatings.flatMap((s) => s.parties).find((p) => p.guestName === 'Alice')).toMatchObject({ paidOnline: 4000, refundable: 4000 });

		const result = await service.cancelParty({
			access, eventId: event.id, reservationId: alice.id, cancelledBy: 'guest', amount: 1000, actorId: actor.id, now: NOW,
		});
		expect(result).toEqual({ ok: true, message: `Réservation annulée, ${euros(1000)} remboursés` });
		expect((await paid.credited()) + (await paid.refunded())).toBe(1000);
	});

	it('cancels a party whose gift card expired, and says what to give back otherwise', async () => {
		const { event, alice, actor, dates } = await seed();
		const paid = await payDepositBy(testDb, alice.id, 'gift card');
		await paid.expireCard();
		const result = await service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates), eventId: event.id, reservationId: alice.id, cancelledBy: 'guest', amount: 1000, actorId: actor.id, now: NOW,
		});
		expect(result).toEqual({ ok: true, message: `Réservation annulée. Carte cadeau expirée : ${euros(1000)} à rendre autrement.` });
		expect(await paid.credited()).toBe(0);
	});
});

describe('cancelParty, when Stripe does not give the money back', () => {
	type Seeded = Awaited<ReturnType<typeof seed>>;
	const cancel = ({ event, alice, actor, dates }: Seeded, amount = 4000) =>
		service.cancelParty({
			access: accessFor(WITH_PERMISSION, dates), eventId: event.id, reservationId: alice.id, cancelledBy: 'guest', amount, actorId: actor.id, now: NOW,
		});
	/** Everything that has to agree, once Alice's evening is cancelled. */
	async function after({ alice, seating }: Seeded) {
		const [booking] = await testDb.select().from(reservations).where(eq(reservations.id, alice.id));
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, alice.id));
		const [room] = await testDb.select().from(eventSessions).where(eq(eventSessions.id, seating.id));
		const journal = await testDb.select().from(auditLog).where(eq(auditLog.entityId, alice.id));
		return { status: booking.status, free: room.availableCapacity, payment, journal, alerts: await moneyAlerts(NOW) };
	}
	/** Alice's two seats are taken. */
	async function seated() {
		const seeded = await seed();
		await testDb.update(eventSessions).set({ availableCapacity: 16 }).where(eq(eventSessions.id, seeded.seating.id));
		return seeded;
	}
	const refuses = (code = 'balance_insufficient') =>
		(bank.refusal = Object.assign(stripeError('StripeInvalidRequestError', 'Insufficient funds in your Stripe balance.'), { code }));

	it('cancels, promises the guest nothing, and tells the staff who has to finish', async () => {
		const seeded = await seated();
		refuses();
		expect(await cancel(seeded)).toEqual({
			ok: true,
			message: `Réservation annulée. Le remboursement de ${euros(4000)} n’est pas passé : prévenez un administrateur.`,
			unfinished: true,
		});

		const { status, free, payment, journal, alerts } = await after(seeded);
		// Alice's seats, and those of the walk-in, who is still there.
		expect({ status, free }).toEqual({ status: 'cancelled', free: 18 });
		expect(payment).toMatchObject({ refundedAmount: 0, status: 'succeeded' });
		expect(notifications.sendCancellationEmail).toHaveBeenCalledOnce();
		expect(JSON.stringify(notifications.sendCancellationEmail.mock.calls[0])).not.toContain('4000');
		expect(notifications.sendRefundEmail).not.toHaveBeenCalled();
		expect(journal).toMatchObject([
			{ action: 'reservation.refund_failed', adminId: seeded.actor.id, metadata: { missing: 4000, reason: 'Insufficient funds in your Stripe balance.' } },
			{ action: 'reservation.cancel', adminId: seeded.actor.id, metadata: { appliedAmount: 0, missing: 4000 } },
		]);
		expect(alerts).toMatchObject([
			{ kind: 'refund_failed', reservationId: seeded.alice.id, amount: 4000, detail: 'Plus assez d’argent sur le compte Stripe', stripeSays: null, guestWasTold: false },
		]);
	});

	it('only the amount that was to be given back is owed, not the whole deposit', async () => {
		const seeded = await seated();
		refuses();
		await cancel(seeded, 1000);
		expect((await after(seeded)).alerts).toMatchObject([{ kind: 'refund_failed', amount: 1000 }]);
	});

	it('names what the gift card got when Stripe refuses the rest', async () => {
		const seeded = await seated();
		const paid = await payDepositBy(testDb, seeded.alice.id, 'both');
		refuses();
		expect(await cancel(seeded)).toMatchObject({
			ok: true,
			message: `Réservation annulée, ${euros(2000)} remboursés. Le remboursement de ${euros(2000)} n’est pas passé : prévenez un administrateur.`,
		});
		expect([await paid.credited(), await paid.refunded()]).toEqual([2000, 0]);
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 2000, giftCardAmount: 2000, isPartialRefund: true });
		expect(notifications.sendCancellationEmail).not.toHaveBeenCalled();
		expect((await after(seeded)).alerts).toMatchObject([{ kind: 'refund_failed', amount: 2000 }]);
	});

	it('an Admin who tries again really asks again, and the guest is told once it goes through', async () => {
		const seeded = await seated();
		const { processRefund } = await import('../../src/lib/server/services/reservations');
		refuses();
		await cancel(seeded);

		expect((await processRefund(seeded.alice.id, 4000, { actorId: seeded.actor.id })).refund).toMatchObject({ amount: 0, missing: { amount: 4000, refused: true } });
		// Refused again: they are not told twice that their evening is cancelled.
		expect(notifications.sendCancellationEmail).toHaveBeenCalledOnce();
		expect((await after(seeded)).alerts).toMatchObject([{ kind: 'refund_failed', amount: 4000 }]);

		bank.refusal = null;
		expect((await processRefund(seeded.alice.id, 4000)).refund).toMatchObject({ amount: 4000, missing: null });
		expect(left()).toBe(4000);
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect((await after(seeded)).alerts).toEqual([]);
	});

	describe('because it does not answer', () => {
		it('says so, and the same amount asked for again does not leave twice', async () => {
			const seeded = await seated();
			const { processRefund } = await import('../../src/lib/server/services/reservations');
			bank.losesAnswers = true;
			expect(await cancel(seeded)).toEqual({
				ok: true,
				message: `Réservation annulée. Stripe n’a pas répondu pour le remboursement de ${euros(4000)} : prévenez un administrateur.`,
				unfinished: true,
			});
			const { status, alerts } = await after(seeded);
			expect(status).toBe('cancelled');
			expect(alerts).toMatchObject([{ kind: 'refund_failed', amount: 4000, detail: expect.stringContaining('n’a pas répondu') }]);
			expect(notifications.sendRefundEmail).not.toHaveBeenCalled();

			bank.losesAnswers = false;
			await processRefund(seeded.alice.id, 4000);
			expect(left()).toBe(4000);
			expect(await after(seeded)).toMatchObject({ payment: { refundedAmount: 4000, lastError: null }, alerts: [] });
		});

		it('nor when it was the guest who cancelled', async () => {
			const seeded = await seated();
			const { cancelByGuest } = await import('../../src/lib/server/services/cancellation');
			const { processRefund } = await import('../../src/lib/server/services/reservations');
			await testDb.update(events).set({ refundPolicyType: 'rules', refundPolicyTiers: [{ hoursBefore: 0, percent: 50 }] });
			bank.losesAnswers = true;
			expect((await cancelByGuest(seeded.alice.id, NOW)).refundAmount).toBe(0);
			expect(notifications.sendCancellationEmail).toHaveBeenCalledOnce();

			bank.losesAnswers = false;
			await processRefund(seeded.alice.id, 2000);
			expect(left()).toBe(2000);
		});

		it('closes the alert by itself when Stripe reports that the money left', async () => {
			const seeded = await seated();
			bank.losesAnswers = true;
			await cancel(seeded);
			await handleRefund({ payment_intent: `pi_${seeded.alice.id}`, amount: 4000, amount_refunded: 4000 } as never);
			expect((await after(seeded)).alerts).toEqual([]);
			expect(notifications.sendRefundEmail.mock.calls.map(([told]) => told.amount)).toEqual([4000]);
		});

		it('is done when the report came while the app was still waiting', async () => {
			const seeded = await seated();
			vi.mocked(stripe.createRefund).mockImplementationOnce(async () => {
				await handleRefund({ payment_intent: `pi_${seeded.alice.id}`, amount: 4000, amount_refunded: 4000 } as never);
				throw stripeError('StripeConnectionError', 'Request timed out.');
			});
			expect(await cancel(seeded)).toEqual({ ok: true, message: `Réservation annulée, ${euros(4000)} remboursés` });
			expect((await after(seeded)).alerts).toEqual([]);
		});
	});

	it('counts as a refusal a refund that Stripe answers already failed', async () => {
		const seeded = await seated();
		vi.mocked(stripe.createRefund).mockResolvedValueOnce({ id: 're_dead', amount: 4000, status: 'failed', failure_reason: 'expired_or_canceled_card' } as never);
		expect(await cancel(seeded)).toMatchObject({ message: expect.stringContaining('n’est pas passé') });
		// Stripe reports it too: it is the same one.
		const { handleRefundFailed } = await import('../../src/lib/server/services/payments');
		await handleRefundFailed({ id: 're_dead', amount: 4000, payment_intent: `pi_${seeded.alice.id}`, charge: null, failure_reason: 'expired_or_canceled_card' } as never);
		const { payment, alerts, journal } = await after(seeded);
		expect(payment.refundedAmount).toBe(0);
		expect(alerts).toMatchObject([{ amount: 4000, detail: 'Carte bancaire du client fermée', guestWasTold: false }]);
		expect(journal).toHaveLength(2);
	});
});

/** A gift card that paid part of a Balance at the door. */
async function payAtDoor(reservationId: string, cents: number) {
	const [card] = await testDb
		.insert(giftCards)
		.values({ code: normaliseGiftCardCode(generateGiftCardCode()), initialAmount: 5000, balance: 5000 - cents, expiresAt: new Date('2199-01-01') })
		.returning();
	await testDb.insert(giftCardLedger).values({ giftCardId: card.id, amount: -cents, reason: 'door', reservationId });
	return {
		balance: async () => (await testDb.select().from(giftCards).where(eq(giftCards.id, card.id)))[0].balance,
		expire: () => testDb.update(giftCards).set({ expiresAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(giftCards.id, card.id)),
		lines: async () =>
			(await testDb.select().from(giftCardLedger).where(eq(giftCardLedger.reservationId, reservationId))).filter((l) => l.amount > 0),
	};
}

describe('what the sheet is told, and what the cancellation does', () => {
	const partyOf = async (eventId: string, access: ReturnType<typeof accessFor>, id: string) => {
		const list = await dayGuestList.getDayGuestList(access, eventId);
		await service.withRefundInfo(access, eventId, list!, NOW);
		return list!.seatings.flatMap((s) => s.parties).find((p) => p.id === id)!;
	};

	it.each([
		['email', { guestEmail: 'alice@example.com', guestPhone: '06 12 34 56 78', notificationPreference: 'email' as const }],
		['sms', { guestEmail: null, guestPhone: '06 12 34 56 78', notificationPreference: 'both' as const }],
		['none', { guestEmail: null, guestPhone: '01 23 45 67 89', notificationPreference: 'both' as const }],
	])('a guest told by %s is written to that way, and only that way', async (reach, contact) => {
		const { event, alice, actor, dates } = await seed();
		await testDb.update(reservations).set(contact).where(eq(reservations.id, alice.id));
		const access = accessFor(WITH_PERMISSION, dates);
		const party = await partyOf(event.id, access, alice.id);
		expect(party.guestReach).toBe(reach);
		// The word, never the address nor the number.
		expect(JSON.stringify(party)).not.toMatch(/example\.com|12 34 56|23 45 67/);

		await service.cancelParty({ access, eventId: event.id, reservationId: alice.id, cancelledBy: 'guest', amount: 0, actorId: actor.id, now: NOW });
		expect(notifications.sendCancellationEmail).toHaveBeenCalledTimes(reach === 'email' ? 1 : 0);
		expect(notifications.sendCancellationSMS).toHaveBeenCalledTimes(reach === 'sms' ? 1 : 0);
	});

	it('tells nothing of the guest to someone who may not cancel', async () => {
		const { event, alice, dates } = await seed();
		const party = await partyOf(event.id, accessFor({ kind: 'assignment', rolePermissions: ['guest_list'] }, dates), alice.id);
		expect(party.guestReach).toBeUndefined();
		expect(party.doorCredit).toBeUndefined();
	});

	it.each([0, 2000])('cancelling with %i cents back credits a gift card used at the door, once', async (amount) => {
		const { event, alice, actor, dates } = await seed();
		const card = await payAtDoor(alice.id, 1000);
		const access = accessFor(WITH_PERMISSION, dates);
		expect((await partyOf(event.id, access, alice.id)).doorCredit).toEqual({ giftCard: 1000, lost: 0, giftCardRefusal: null });

		const cancel = () =>
			service.cancelParty({ access, eventId: event.id, reservationId: alice.id, cancelledBy: 'guest', amount, actorId: actor.id, now: NOW });
		const results = await Promise.all([cancel(), cancel()]);
		await cancel();

		expect(await card.balance()).toBe(5000);
		expect(await card.lines()).toHaveLength(1);
		const done = results.find((r) => r.ok)!;
		expect(done.ok && done.message).toContain(backOnDoorCardFr(1000, 'EUR'));
	});

	it('cancels all the same when the card takes nothing back, and keeps the money in À traiter', async () => {
		const { event, alice, actor, dates } = await seed();
		const card = await payAtDoor(alice.id, 1000);
		await card.expire();
		const access = accessFor(WITH_PERMISSION, dates);
		expect((await partyOf(event.id, access, alice.id)).doorCredit).toEqual({ giftCard: 0, lost: 1000, giftCardRefusal: 'expired' });

		const result = await service.cancelParty({
			access, eventId: event.id, reservationId: alice.id, cancelledBy: 'germinal', actorId: actor.id, now: NOW,
		});

		expect(result.ok && result.message).toContain(owedOtherwiseFr('expired', 1000, 'EUR'));
		expect(await card.balance()).toBe(4000);
		// The Deposit still goes back whole, through the bank.
		expect(left()).toBe(4000);
		const alerts = await moneyAlerts(NOW);
		expect(alerts).toMatchObject([{ kind: 'gift_card_lost', amount: 1000, detail: owedOtherwiseFr('expired', 1000, 'EUR') }]);
	});
});

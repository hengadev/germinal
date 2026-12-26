// @vitest-environment node
/**
 * What the Guest is told when Stripe reports a refund (`charge.refunded`).
 *
 * Stripe reports every refund, the app's own included. Those are already
 * recorded on the payment and announced to the Guest, so nothing more is
 * sent. A refund made by hand in the Stripe dashboard is news: the Guest is
 * told what it gives back, and never that a Reservation that still stands
 * was cancelled.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { eventSessions, events, payments, reservations, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/services/stripe', () => ({
	createCheckoutSession: vi.fn(),
	cancelCheckoutSession: vi.fn().mockResolvedValue(undefined),
	// Stripe refunds exactly what it is asked to.
	createRefund: vi.fn(async (_paymentIntentId: string, amount?: number) => ({
		id: 're_test_mock',
		amount: amount ?? 0,
		status: 'succeeded',
	})),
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

let handleRefund: typeof import('../../src/lib/server/services/payments').handleRefund;
let processRefund: typeof import('../../src/lib/server/services/reservations').processRefund;
let changeGuests: typeof import('../../src/lib/server/services/party-size').changeGuests;

beforeAll(async () => {
	({ handleRefund } = await import('../../src/lib/server/services/payments'));
	({ processRefund } = await import('../../src/lib/server/services/reservations'));
	({ changeGuests } = await import('../../src/lib/server/services/party-size'));
});

beforeEach(async () => {
	vi.clearAllMocks();
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

const HOUR = 3_600_000;
const DEPOSIT = 5000;

/** 4 Guests at 25.00: total 100.00, Deposit 50.00 paid online. */
async function seedParty(
	options: { status?: 'confirmed' | 'cancelled'; startsInHours?: number; sms?: boolean } = {}
) {
	const startTime = new Date(Date.now() + (options.startsInHours ?? 48) * HOUR);
	const endTime = new Date(startTime.getTime() + 2 * HOUR);
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: startTime, endDate: endTime, visibility: 'public' })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: await seedServiceForSession(testDb, event.id, startTime, endTime),
			startTime,
			endTime,
			totalCapacity: 20,
			availableCapacity: 16,
		})
		.returning();
	const [party] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id,
			guestEmail: 'alice@example.com',
			guestName: 'Alice Martin',
			guestPhone: options.sms ? '+33600000000' : null,
			notificationPreference: options.sms ? 'both' : 'email',
			locale: 'fr',
			quantity: 4,
			totalAmount: 10000,
			depositAmount: DEPOSIT,
			balanceAmount: 10000 - DEPOSIT,
			currency: 'EUR',
			status: options.status ?? 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(Date.now() + HOUR),
		})
		.returning();
	const [payment] = await testDb
		.insert(payments)
		.values({
			reservationId: party.id,
			stripePaymentIntentId: `pi_${party.id}`,
			amount: DEPOSIT,
			status: 'succeeded',
			idempotencyKey: crypto.randomUUID(),
		})
		.returning();
	await testDb.update(reservations).set({ paymentId: payment.id }).where(eq(reservations.id, party.id));
	return { party, payment };
}

type Party = Awaited<ReturnType<typeof seedParty>>;

/** Stripe's event: what the charge has given back in all, so far. */
const stripeReports = ({ payment }: Party, refundedSoFar: number) =>
	handleRefund({
		payment_intent: payment.stripePaymentIntentId,
		amount: payment.amount,
		amount_refunded: refundedSoFar,
	} as Parameters<typeof handleRefund>[0]);

const paymentOf = async ({ payment }: Party) =>
	(await testDb.select().from(payments).where(eq(payments.id, payment.id)))[0];

const statusOf = async ({ party }: Party) =>
	(await testDb.select({ status: reservations.status }).from(reservations).where(eq(reservations.id, party.id)))[0].status;

describe('a refund made by hand in the Stripe dashboard', () => {
	it('tells the amount, and that the Reservation is still valid', async () => {
		const s = await seedParty();
		await stripeReports(s, 1500);

		expect(await statusOf(s)).toBe('confirmed');
		expect(await paymentOf(s)).toMatchObject({ refundedAmount: 1500, status: 'partially_refunded' });
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({
			guestEmail: 'alice@example.com',
			amount: 1500,
			reservationState: 'valid',
		});
	});

	it('tells what this refund gives back, not the total so far', async () => {
		const s = await seedParty();
		await stripeReports(s, 1500);
		await stripeReports(s, 2500);

		expect(notifications.sendRefundEmail.mock.calls.map(([data]) => data.amount)).toEqual([1500, 1000]);
		expect(await paymentOf(s)).toMatchObject({ refundedAmount: 2500 });
	});

	it('says nothing of the Reservation when everything is given back: a cancellation often follows', async () => {
		const s = await seedParty();
		await stripeReports(s, DEPOSIT);

		expect(await paymentOf(s)).toMatchObject({ refundedAmount: DEPOSIT, status: 'refunded' });
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: DEPOSIT, reservationState: 'unmentioned' });
	});

	it('says nothing of it either once the Seating is over', async () => {
		const s = await seedParty({ startsInHours: -48 });
		await stripeReports(s, 1500);

		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 1500, reservationState: 'unmentioned' });
	});

	it('says that the Reservation was cancelled when it was', async () => {
		const s = await seedParty({ status: 'cancelled' });
		await stripeReports(s, 1500);

		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({
			amount: 1500,
			isPartialRefund: true,
			reservationState: 'cancelled',
		});
	});

	it('tells the same by SMS', async () => {
		const s = await seedParty({ sms: true });
		await stripeReports(s, 1500);

		expect(notifications.sendRefundSMS).toHaveBeenCalledOnce();
		expect(notifications.sendRefundSMS.mock.calls[0][0]).toMatchObject({ amount: 1500, reservationState: 'valid' });
	});
});

describe('a refund the app made itself, then reported by Stripe', () => {
	it('announces a cancellation once', async () => {
		const s = await seedParty({ sms: true });
		await processRefund(s.party.id, undefined, { cancelling: true });
		await stripeReports(s, DEPOSIT);

		expect(await statusOf(s)).toBe('cancelled');
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundSMS).toHaveBeenCalledOnce();
	});

	it('announces a smaller party once, as a change', async () => {
		const s = await seedParty();
		const [actor] = await testDb
			.insert(users)
			.values({ email: `anne-${crypto.randomUUID()}@example.com`, firstName: 'Anne', lastName: 'Mine', passwordHash: 'x', role: 'admin' })
			.returning();
		// 1 Guest left: 25.00 due, 50.00 paid.
		const result = await changeGuests({ reservationId: s.party.id, quantity: 1, actorId: actor.id, refundAmount: 2500 });
		expect(result).toMatchObject({ ok: true, refunded: 2500 });
		await stripeReports(s, 2500);

		expect(await statusOf(s)).toBe('confirmed');
		expect(notifications.sendReservationModifiedEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundEmail).not.toHaveBeenCalled();
	});
});

describe('the way Stripe delivers its events', () => {
	it('announces once an event delivered twice at the same time', async () => {
		const s = await seedParty();
		await Promise.all([stripeReports(s, 1500), stripeReports(s, 1500)]);

		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
	});

	it('ignores an older event that arrives late', async () => {
		const s = await seedParty();
		await stripeReports(s, 2500);
		await stripeReports(s, 1500);

		expect(await paymentOf(s)).toMatchObject({ refundedAmount: 2500 });
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
	});

	it('keeps a failure recorded after the refund that Stripe reports', async () => {
		const s = await seedParty({ status: 'cancelled' });
		await testDb
			.update(payments)
			.set({ refundedAmount: 1500, status: 'partially_refunded', lastError: 'Refund failed: Card declined' })
			.where(eq(payments.id, s.payment.id));
		await stripeReports(s, 1500);

		expect(await paymentOf(s)).toMatchObject({ lastError: 'Refund failed: Card declined' });
	});
});

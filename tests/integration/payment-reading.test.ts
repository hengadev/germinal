// @vitest-environment node
/**
 * « Traiter de nouveau »: Stripe is asked again about a payment whose answer never came, and what
 * it says does what its own message would have done, once. Stripe is played by this file.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, events, eventSessions, payments, reservations, users } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();
const { ticket, refundEmail, refund, session, intent } = vi.hoisted(() => ({
	ticket: vi.fn(), refundEmail: vi.fn(), refund: vi.fn(), session: vi.fn(), intent: vi.fn()
}));

vi.mock('../../src/lib/server/services/email', () => ({ sendTicketConfirmationEmail: ticket, sendRefundEmail: refundEmail }));
vi.mock('../../src/lib/server/services/sms', () => ({ sendTicketConfirmationSMS: vi.fn(), sendRefundSMS: vi.fn() }));
vi.mock('../../src/lib/server/services/stripe', () => ({
	createRefund: refund,
	getStripeClient: () => ({ checkout: { sessions: { retrieve: session } }, paymentIntents: { retrieve: intent } })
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
	get db() {
		return testDb;
	},
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

import { nextOf, readPaymentAgain } from '../../src/lib/server/services/payment-reading';

let actorId: string;
let seatingId: string;

afterAll(closeTestDatabase);

beforeEach(async () => {
	vi.resetAllMocks();
	refund.mockResolvedValue({ id: 're_1', amount: 5000, status: 'succeeded' });
	session.mockImplementation(async (id: string) => ({ id, payment_status: 'paid', payment_intent: 'pi_real' }));
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	actorId = admin.id;
	const [event] = await testDb
		.insert(events)
		.values({ titleFr: 'Table d’hiver', titleEn: 'Winter Table', startDate: new Date('2099-01-01'), endDate: new Date('2099-12-31'), visibility: 'public' })
		.returning();
	const startTime = new Date('2099-06-01T18:00:00Z');
	const endTime = new Date('2099-06-01T22:00:00Z');
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime, endTime, totalCapacity: 12, availableCapacity: 10, published: true })
		.returning();
	seatingId = seating.id;
});

type Status = 'pending' | 'confirmed' | 'cancelled' | 'expired';
async function paid(status: Status, stripePaymentIntentId = 'cs_1') {
	const [booking] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId, guestName: 'Alice Fontaine', guestEmail: 'alice@exemple.fr', quantity: 2, totalAmount: 5000, depositAmount: 5000,
			balanceAmount: 0, currency: 'EUR', status, accessToken: crypto.randomUUID(), expiresAt: new Date('2099-01-01')
		})
		.returning();
	const [payment] = await testDb
		.insert(payments)
		.values({ reservationId: booking.id, stripePaymentIntentId, amount: 5000, currency: 'EUR', status: 'pending', idempotencyKey: crypto.randomUUID() })
		.returning();
	const now = async () => ({
		reservation: (await testDb.select().from(reservations).where(eq(reservations.id, booking.id)))[0].status,
		payment: (await testDb.select().from(payments).where(eq(payments.id, payment.id)))[0]
	});
	const read = (expected = nextOf(payment, status) ?? '') => readPaymentAgain({ paymentId: payment.id, expected, actorId });
	return { now, read };
}
const journal = async () => (await testDb.select().from(auditLog)).map(({ action, metadata }: typeof auditLog.$inferSelect) => ({ action, metadata }));

describe('a payment that Stripe has received', () => {
	it('confirms its Reservation once and sends one Ticket, for two Admins at the same time', async () => {
		const { now, read } = await paid('pending');
		const outcomes = await Promise.all([read(), read()]);
		expect(outcomes.filter(({ ok }) => ok)).toEqual([{ ok: true, message: 'La réservation est confirmée.' }]);
		expect(await now()).toMatchObject({ reservation: 'confirmed', payment: { status: 'succeeded', stripePaymentIntentId: 'pi_real', webhookProcessedAt: expect.any(Date) } });
		expect(ticket).toHaveBeenCalledTimes(1);
		expect(await journal()).toEqual([{ action: 'payment.read_again', metadata: { outcome: 'confirmed' } }]);
	});

	it.each(['cancelled', 'expired'] as const)('is given back once for a Reservation that is %s, which it does not confirm', async (status) => {
		const { now, read } = await paid(status);
		const outcomes = await Promise.all([read(), read()]);
		expect(outcomes.filter(({ ok }) => ok)).toHaveLength(1);
		expect(await now()).toMatchObject({ reservation: status, payment: { status: 'refunded' } });
		expect(new Set(refund.mock.calls.map(([, , options]) => options.idempotencyKey)).size).toBe(1);
		expect(refundEmail).toHaveBeenCalledTimes(1);
		expect(await read()).toMatchObject({ ok: false });
		expect(await journal()).toEqual([{ action: 'payment.read_again', metadata: { outcome: 'refunded' } }]);
	});

	it('is only noted for a Reservation that is confirmed already', async () => {
		const { now, read } = await paid('confirmed');
		expect(await read()).toMatchObject({ ok: true });
		expect(await now()).toMatchObject({ reservation: 'confirmed', payment: { status: 'succeeded', stripePaymentIntentId: 'pi_real' } });
		expect(ticket).not.toHaveBeenCalled();
		expect(refund).not.toHaveBeenCalled();
		expect(await journal()).toEqual([{ action: 'payment.read_again', metadata: { outcome: 'noted' } }]);
	});

	it('is not noted over what has been given back', async () => {
		const { now, read } = await paid('confirmed');
		await testDb.update(payments).set({ status: 'refunded', refundedAmount: 5000 });
		expect(await read()).toMatchObject({ ok: false });
		expect(await now()).toMatchObject({ payment: { status: 'refunded', refundedAmount: 5000 } });
		expect(await journal()).toEqual([]);
	});

	it('is read under its own id too', async () => {
		intent.mockResolvedValue({ id: 'pi_1', status: 'succeeded', latest_charge: 'ch_1' });
		const { now, read } = await paid('pending', 'pi_1');
		expect(await read()).toMatchObject({ ok: true });
		expect(await now()).toMatchObject({ reservation: 'confirmed', payment: { stripeChargeId: 'ch_1' } });
	});
});

describe('nothing changes', () => {
	const untouched = { payment: { status: 'pending', webhookProcessedAt: null } };

	it('when Stripe has not received the money', async () => {
		session.mockResolvedValue({ id: 'cs_1', payment_status: 'unpaid', payment_intent: null });
		const { now, read } = await paid('pending');
		expect(await read()).toEqual({ ok: false, error: 'Stripe n’a pas reçu ce paiement. Rien n’a changé.' });
		expect(await now()).toMatchObject({ reservation: 'pending', ...untouched });
	});

	it('when the Reservation is no longer what the Admin read', async () => {
		const { now, read } = await paid('expired');
		expect(await read('confirm')).toMatchObject({ ok: false, error: expect.stringContaining('a changé entre-temps') });
		expect(await now()).toMatchObject({ reservation: 'expired', ...untouched });
		expect(session).not.toHaveBeenCalled();
	});

	it('when Stripe does not answer', async () => {
		session.mockRejectedValue(new Error('timeout'));
		const { now, read } = await paid('pending');
		expect(await read()).toMatchObject({ ok: false });
		expect(await now()).toMatchObject({ reservation: 'pending', ...untouched });
		expect(await journal()).toEqual([]);
	});
});

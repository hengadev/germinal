/**
 * A payment whose answer from Stripe never came: an Admin has Stripe asked again, and what it
 * says goes through the function that its own message would have reached. So the Reservation is
 * confirmed once, its Ticket leaves, and a payment that came too late is given back.
 */
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type Stripe from 'stripe';
import { logger } from '#lib/server/logger.ts';
import { db } from '../db';
import { payments } from '../db/schema';
import { recordAuditLog, recordAuditLogIn } from './audit-log';
import { handleCheckoutSuccess, handlePaymentSuccess, type PaymentOutcome } from './payments';

/** What Stripe's answer would do of it, if the money was received. Null: nothing. */
export type PaymentNext = 'confirm' | 'refund' | 'note' | null;

/** Until Stripe has answered, a payment is known by its page of payment (`cs_…`). */
const isCheckout = (stripeId: string) => stripeId.startsWith('cs_');

export function nextOf(payment: { stripePaymentIntentId: string }, reservationStatus: string | undefined): PaymentNext {
	if (reservationStatus === 'pending') return 'confirm';
	if (reservationStatus === 'confirmed') return 'note';
	return isCheckout(payment.stripePaymentIntentId) && (reservationStatus === 'expired' || reservationStatus === 'cancelled') ? 'refund' : null;
}

export type ReadingOutcome = { ok: true; message: string } | { ok: false; error: string };
const no = (error: string): ReadingOutcome => ({ ok: false, error });

export async function readPaymentAgain({
	paymentId,
	expected,
	actorId,
}: {
	paymentId: string;
	/** What the Admin was told would happen. */
	expected: string;
	actorId: string;
}): Promise<ReadingOutcome> {
	const payment = await db.query.payments.findFirst({
		where: eq(payments.id, paymentId),
		with: { reservation: { columns: { id: true, status: true } } },
	});
	if (!payment) return no('Ce paiement n’existe plus.');
	if (payment.webhookProcessedAt) return no('Ce paiement a déjà été traité. Rien n’a changé.');
	const next = nextOf(payment, payment.reservation?.status);
	if (!next) return no('Il n’y a rien à faire de ce paiement d’ici.');
	// A Reservation that has expired meanwhile would be refunded, not confirmed.
	if (next !== expected) return no('La réservation a changé entre-temps. Rechargez la page. Rien n’a été fait.');

	const stripeId: string = payment.stripePaymentIntentId;
	let outcome: PaymentOutcome;
	let intentId: string | null = null;
	try {
		const { getStripeClient } = await import('./stripe');
		const stripe = getStripeClient();
		let paid: () => Promise<PaymentOutcome>;
		if (isCheckout(stripeId)) {
			const session: Stripe.Checkout.Session = await stripe.checkout.sessions.retrieve(stripeId);
			if (session.payment_status !== 'paid') return no('Stripe n’a pas reçu ce paiement. Rien n’a changé.');
			intentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;
			paid = () => handleCheckoutSuccess(session);
		} else {
			const intent: Stripe.PaymentIntent = await stripe.paymentIntents.retrieve(stripeId);
			if (intent.status !== 'succeeded') return no('Stripe n’a pas reçu ce paiement. Rien n’a changé.');
			intentId = intent.id;
			paid = () => handlePaymentSuccess(intent);
		}
		outcome = next === 'note' ? undefined : await paid();
	} catch (err) {
		logger.error({ err, paymentId }, '[Payments] Reading a payment again at Stripe failed');
		return no('Stripe n’a pas répondu, ou a refusé. Rechargez la page avant de réessayer.');
	}

	if (outcome) {
		await recordAuditLog({
			adminId: actorId,
			action: 'payment.read_again',
			entityType: 'reservation',
			entityId: payment.reservationId,
			metadata: { outcome },
		});
		return {
			ok: true,
			message:
				outcome === 'confirmed'
					? 'La réservation est confirmée.'
					: 'La réservation n’attendait plus ce paiement : il est remboursé en entier.',
		};
	}
	if (next !== 'note') return no('Ce paiement vient d’être traité, ou il ne peut pas l’être d’ici. Rechargez la page.');

	// Confirmed already: only what was received is noted, so that it can be refunded one day. Never
	// over what has been given back.
	const noted = await db.transaction(async (tx: typeof db) => {
		const rows = await tx
			.update(payments)
			.set({ status: 'succeeded', webhookProcessedAt: new Date(), updatedAt: new Date(), ...(intentId ? { stripePaymentIntentId: intentId } : {}) })
			.where(and(eq(payments.id, paymentId), isNull(payments.webhookProcessedAt), inArray(payments.status, ['pending', 'failed'])))
			.returning({ id: payments.id });
		if (rows.length === 0) return false;
		await recordAuditLogIn(tx, {
			adminId: actorId,
			action: 'payment.read_again',
			entityType: 'reservation',
			entityId: payment.reservationId,
			metadata: { outcome: 'noted' },
		});
		return true;
	});
	return noted ? { ok: true, message: 'La réservation était déjà confirmée : le paiement est noté comme reçu.' } : no('Ce paiement a déjà été traité. Rien n’a changé.');
}

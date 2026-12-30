import { db } from '../db';
import { logger } from '#lib/server/logger.ts';
import { auditLog, payments } from '../db/schema';
import { and, eq, isNull, or } from 'drizzle-orm';
import type Stripe from 'stripe';
import { sendTicketNotifications } from './ticket-notifications';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import type { RefundedReservationState } from '#lib/types/reservations.ts';
import { confirmReservationForPayment, expireReservationForFailedPayment } from './reservation-transitions';
import { depositPaid, OWED_OTHERWISE_ACTION as REFUND_FAILED_ACTION } from './deposit';
import {
	givenUpJournalId,
	lastErrorAfterRefund,
	readRefundFailure,
	someRefundWasGivenUp,
	targetAfter,
	writeRefundFailure,
} from './refund-failure';

/**
 * Find the payment of a Stripe object by any of the ids it may be stored
 * under: the Checkout Session id (the placeholder written at booking time)
 * or the PaymentIntent id a paid session swaps it for — so a delivery
 * retried after the swap still finds its payment.
 */
async function findPaymentByStripeId(...stripeIds: (string | null)[]) {
	const ids = stripeIds.filter((id): id is string => Boolean(id));
	if (ids.length === 0) return null;
	const payment = await db.query.payments.findFirst({
		where: or(...ids.map((id) => eq(payments.stripePaymentIntentId, id))),
		with: {
			reservation: {
				with: {
					eventSession: {
						with: { event: true },
					},
				},
			},
		},
	});
	return payment ?? null;
}

type PaymentWithReservation = NonNullable<Awaited<ReturnType<typeof findPaymentByStripeId>>>;

/** What this very delivery did; undefined when there was nothing to do, or another did it. */
export type PaymentOutcome = 'confirmed' | 'refunded' | undefined;

/**
 * Handle successful payment from Stripe webhook
 */
export async function handlePaymentSuccess(paymentIntent: Stripe.PaymentIntent): Promise<PaymentOutcome> {
	const payment = await findPaymentByStripeId(paymentIntent.id);

	if (!payment) {
		console.warn(`Payment not found for PaymentIntent: ${paymentIntent.id}`);
		return;
	}

	// pending → confirmed through the Reservation transitions module: one
	// conditional update, so concurrent or repeated deliveries confirm once,
	// and a Reservation that is no longer pending is left alone.
	const outcome = await confirmReservationForPayment({
		reservationId: payment.reservationId,
		paymentId: payment.id,
		paymentIntentId: paymentIntent.id,
		stripeChargeId: typeof paymentIntent.latest_charge === 'string'
			? paymentIntent.latest_charge
			: paymentIntent.latest_charge?.id ?? null,
	});

	if (!outcome.won) {
		logger.info(
			{ reservationId: payment.reservationId, status: outcome.status },
			'Reservation no longer pending; success not confirmed',
		);
		return;
	}

	// Send the Ticket (email, and SMS if opted in); failures are logged, never thrown.
	await sendTicketNotifications(payment.reservation);
	return 'confirmed';
}

/**
 * Handle checkout.session.completed — and the
 * checkout.session.async_payment_succeeded that follows it for a delayed
 * payment method — from the Stripe webhook.
 *
 * Only a session Stripe reports as **paid** confirms its Reservation: a
 * delayed method completing unpaid confirms nothing (its async events
 * decide later). Confirmation is the Reservation transitions module's
 * pending → confirmed conditional update, so concurrent or repeated
 * deliveries confirm once and send one Ticket. A paid session arriving
 * after the Reservation's hold is gone (expired or cancelled) is refunded
 * in full instead — the seats were already released, so the Reservation
 * and the Seating's capacity stay untouched.
 */
export async function handleCheckoutSuccess(session: Stripe.Checkout.Session): Promise<PaymentOutcome> {
	// A gift card session has no Reservation and no payment row: route it
	// to the gift card service before any payment lookup (issue 064).
	const { isGiftCardCheckoutSession, handleGiftCardCheckoutSession } = await import('./gift-cards');
	if (isGiftCardCheckoutSession(session)) {
		await handleGiftCardCheckoutSession(session);
		return;
	}

	const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;

	// The payment is stored under the Checkout Session id as a placeholder
	// until a paid session swaps in the real PaymentIntent id; look it up by
	// either, so a delivery retried after the swap still finds it.
	const payment = await findPaymentByStripeId(session.id, paymentIntentId);
	if (!payment) {
		console.warn(`Payment not found for Checkout Session: ${session.id}`);
		return;
	}

	if (session.payment_status !== 'paid') {
		logger.info(
			{ checkoutSessionId: session.id, paymentStatus: session.payment_status },
			'Checkout Session completed without payment; nothing confirmed',
		);
		return;
	}

	const outcome = await confirmReservationForPayment({
		reservationId: payment.reservationId,
		paymentId: payment.id,
		paymentIntentId,
	});

	if (outcome.won) {
		// Send the Ticket (email, and SMS if opted in) once, after the
		// confirmation is committed; failures are logged, never thrown.
		await sendTicketNotifications(payment.reservation);
		return 'confirmed';
	}

	// Another delivery moved the Reservation first. A duplicate of a
	// confirmation lands here as 'confirmed' and does nothing; a payment
	// that arrived after the hold expired is refunded in full.
	if (outcome.status === 'expired' || outcome.status === 'cancelled') {
		return refundLatePayment(payment, paymentIntentId);
	}

	logger.info(
		{ reservationId: payment.reservationId, status: outcome.status },
		'Reservation already handled by another delivery; nothing to do',
	);
}

/**
 * A paid Checkout Session arrived for a Reservation whose hold is already
 * gone (expired or cancelled): the seats were released, so the money goes
 * back in full. The Stripe refund carries an idempotency key derived from
 * the payment id, so concurrent or repeated deliveries of the same event
 * ask Stripe for the same refund; the payment is marked refunded by a
 * conditional update, so the Guest is notified once. The Reservation's
 * status and the Seating's capacity are deliberately untouched.
 */
async function refundLatePayment(payment: PaymentWithReservation, paymentIntentId: string | null): Promise<PaymentOutcome> {
	if (!paymentIntentId) {
		logger.error(
			{ paymentId: payment.id },
			'Paid Checkout Session for a released Reservation carries no PaymentIntent id; refund it by hand',
		);
		return;
	}
	if (payment.status === 'refunded') {
		return;
	}
	// Someone has closed a refused refund by hand since, and Stripe does not
	// know it: a delivery tried again would pay the Guest a second time.
	if ((await depositPaid(db, payment.reservationId)).refusedClosed.length > 0) {
		logger.warn({ paymentId: payment.id }, 'Late payment already settled by hand: not refunded again');
		return;
	}

	const { createRefund } = await import('./stripe');
	// A Stripe failure propagates, so the webhook answers 5xx and Stripe
	// retries; the idempotency key keeps the retry from double-refunding.
	const refund = await createRefund(paymentIntentId, payment.amount, {
		idempotencyKey: `late-payment-refund-${payment.id}`,
	});

	// Claim the recording (and the notification) for one delivery only.
	const claimed = await db.update(payments)
		.set({
			status: 'refunded',
			refundedAmount: refund.amount,
			// Keep the payment correlatable with the charge.refunded event.
			stripePaymentIntentId: paymentIntentId,
			webhookProcessedAt: new Date(),
			updatedAt: new Date(),
		})
		.where(and(
			eq(payments.id, payment.id),
			isNull(payments.webhookProcessedAt),
		))
		.returning({ id: payments.id });

	if (claimed.length === 0) {
		logger.info({ paymentId: payment.id }, 'Late-payment refund already recorded by another delivery');
		return;
	}

	// Notify the Guest — best-effort, never blocks the webhook response.
	try {
		const { sendRefundEmail } = await import('./email');
		// Issue 026: the email is written in the Guest's language.
		const lang = payment.reservation.locale === 'fr' ? 'fr' : 'en';
		const event = payment.reservation.eventSession.event;
		await sendRefundEmail({
			guestEmail: payment.reservation.guestEmail,
			guestName: payment.reservation.guestName,
			eventTitle: (lang === 'fr' ? event.titleFr || event.titleEn : event.titleEn) || '',
			sessionTitle: seatingTitle(payment.reservation.eventSession, lang, {
				timeZone: payment.reservation.eventSession.event.timeZone,
			}),
			sessionStartTime: payment.reservation.eventSession.startTime,
			timeZone: payment.reservation.eventSession.event.timeZone,
			reservationId: payment.reservation.id,
			amount: refund.amount,
			currency: payment.currency,
			isPartialRefund: false,
			locale: lang,
		});
	} catch (error) {
		logger.error({ err: error }, 'Failed to send late-payment refund email');
	}

	if (payment.reservation.guestPhone && payment.reservation.notificationPreference !== 'email') {
		try {
			const { sendRefundSMS } = await import('./sms');
			await sendRefundSMS({
				phone: payment.reservation.guestPhone,
				name: payment.reservation.guestName,
				event: payment.reservation.eventSession.event,
				amount: refund.amount,
				currency: payment.currency,
				// Issue 027: the SMS is written in the Guest's language.
				locale: payment.reservation.locale === 'fr' ? 'fr' : 'en',
			});
		} catch (error) {
			logger.error({ err: error }, 'Failed to send late-payment refund SMS');
		}
	}
	return 'refunded';
}

/**
 * Fail a payment and expire its Reservation, restoring the Seating's
 * capacity — what every payment failure does (a card declined at checkout,
 * or the async failure of a delayed payment method). Shared by
 * {@link handlePaymentFailure} and {@link handleAsyncPaymentFailed}.
 */
async function failPaymentAndExpireReservation(
	payment: PaymentWithReservation,
	lastError: string | null
) {
	// pending → expired through the Reservation transitions module: a
	// failure delivered twice, or racing the expiry job, restores capacity once.
	const { won } = await expireReservationForFailedPayment({
		reservationId: payment.reservationId,
		paymentId: payment.id,
		lastError,
	});
	if (won) {
		logger.info(`[Payment Failure] Restored ${payment.reservation.quantity} tickets for reservation ${payment.reservationId}`);
	}
}

/**
 * Handle failed payment from Stripe webhook
 * Immediately expires the reservation and restores capacity
 */
export async function handlePaymentFailure(paymentIntent: Stripe.PaymentIntent) {
	const payment = await findPaymentByStripeId(paymentIntent.id);

	if (!payment) {
		return;
	}

	if (payment.webhookProcessedAt) {
		logger.info(`Webhook already processed for payment: ${payment.id}`);
		return;
	}

	await failPaymentAndExpireReservation(payment, paymentIntent.last_payment_error?.message ?? null);
}

/**
 * Handle checkout.session.async_payment_failed: a delayed payment method
 * (one whose checkout.session.completed arrived unpaid) failed after the
 * session completed. Handled like any payment failure — the Reservation
 * expires and the Seating's capacity is restored.
 */
export async function handleAsyncPaymentFailed(session: Stripe.Checkout.Session) {
	// A gift card session that failed asynchronously issues nothing and has
	// no Reservation to expire (issue 064).
	const { isGiftCardCheckoutSession } = await import('./gift-cards');
	if (isGiftCardCheckoutSession(session)) {
		logger.info(
			{ checkoutSessionId: session.id },
			'Gift card Checkout Session failed; nothing to do',
		);
		return;
	}

	const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : null;
	const payment = await findPaymentByStripeId(session.id, paymentIntentId);

	if (!payment) {
		return;
	}

	if (payment.webhookProcessedAt) {
		logger.info(`Webhook already processed for payment: ${payment.id}`);
		return;
	}

	await failPaymentAndExpireReservation(payment, 'Asynchronous payment failed');
}

/**
 * Handle refund from Stripe webhook.
 *
 * Stripe reports every refund. The app's own are already recorded on the
 * payment and announced to the Guest by the action that made them: nothing
 * is left to do. (Should the event overtake that record, by a few
 * milliseconds, the Guest reads of the refund twice, rightly both times.)
 * One issued directly in the Stripe dashboard is found out here, after the
 * fact: it is recorded, and the Guest is told what it gives back, whether or
 * not their Reservation still stands.
 */
export async function handleRefund(charge: Stripe.Charge) {
	if (!charge.payment_intent) {
		return;
	}

	const payment = await db.query.payments.findFirst({
		where: eq(payments.stripePaymentIntentId, charge.payment_intent as string),
		with: {
			reservation: {
				with: {
					eventSession: {
						with: { event: true },
					},
				},
			},
		},
	});

	if (!payment) {
		return;
	}

	// Once Stripe has given a refund up, this event may still count it, all the
	// more when it comes late: only the list of the refunds tells the truth.
	const refundedSoFar = (await someRefundWasGivenUp(payment.reservationId))
		? await (await import('./stripe')).refundedByStripe(payment.stripePaymentIntentId)
		: charge.amount_refunded;
	const isFullyRefunded = refundedSoFar === charge.amount;

	// What this event adds to the refunds already recorded. Read under a lock,
	// so an event delivered twice is announced once. Nothing to add: the app
	// made this refund itself, or the event arrives late.
	const newlyRefunded = await db.transaction(async (tx: typeof db) => {
		const [{ recorded, lastError }] = await tx
			.select({ recorded: payments.refundedAmount, lastError: payments.lastError })
			.from(payments)
			.where(eq(payments.id, payment.id))
			.for('update');
		if (refundedSoFar <= recorded) return 0;

		await tx.update(payments)
			.set({
				status: isFullyRefunded ? 'refunded' : 'partially_refunded',
				refundedAmount: refundedSoFar,
				// Less than what is owed leaves the rest in À traiter.
				lastError: lastErrorAfterRefund(lastError, { amount: payment.amount, refundedAmount: refundedSoFar }),
				updatedAt: new Date(),
			})
			.where(eq(payments.id, payment.id));
		return refundedSoFar - recorded;
	});

	if (newlyRefunded === 0) {
		logger.info({ paymentId: payment.id }, 'Refund reported by Stripe already recorded');
		return;
	}

	// Notify the guest — best-effort, never blocks the webhook response
	const reservation = payment.reservation;
	if (reservation) {
		// A Reservation that still stands is never told as cancelled. It is
		// said to be valid only when that helps: not once its Seating is over,
		// nor when everything was given back, which often comes before a
		// cancellation (« Remboursées mais toujours actives », À traiter).
		const reservationState: RefundedReservationState =
			reservation.status !== 'confirmed'
				? 'cancelled'
				: isFullyRefunded || reservation.eventSession.endTime <= new Date()
					? 'unmentioned'
					: 'valid';
		try {
			const { sendRefundEmail } = await import('./email');
			// Issue 026: the email is written in the Guest's language.
			const lang = reservation.locale === 'fr' ? 'fr' : 'en';
			await sendRefundEmail({
				guestEmail: reservation.guestEmail,
				guestName: reservation.guestName,
				eventTitle: (lang === 'fr' ? reservation.eventSession.event.titleFr || reservation.eventSession.event.titleEn : reservation.eventSession.event.titleEn) || '',
				sessionTitle: seatingTitle(reservation.eventSession, lang, { timeZone: reservation.eventSession.event.timeZone }),
				sessionStartTime: reservation.eventSession.startTime,
				timeZone: reservation.eventSession.event.timeZone,
				reservationId: reservation.id,
				amount: newlyRefunded,
				currency: payment.currency,
				isPartialRefund: !isFullyRefunded,
				reservationState,
				locale: lang,
			});
		} catch (error) {
			logger.error({ err: error }, 'Failed to send refund email');
			// Don't throw - the payment/refund was already recorded successfully
		}

		if (reservation.guestPhone && reservation.notificationPreference !== 'email') {
			try {
				const { sendRefundSMS } = await import('./sms');
				await sendRefundSMS({
					phone: reservation.guestPhone,
					name: reservation.guestName,
					event: reservation.eventSession.event,
					amount: newlyRefunded,
					currency: payment.currency,
					reservationState,
					// Issue 027: the SMS is written in the Guest's language.
					locale: reservation.locale === 'fr' ? 'fr' : 'en',
				});
			} catch (error) {
				logger.error({ err: error }, 'Failed to send refund SMS');
				// Don't throw - email might have been sent
			}
		}
	}
}

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : (value?.id ?? null));

/**
 * Handle refund.failed: Stripe had accepted a refund, made here or in its
 * dashboard, and gives it up, sometimes weeks later (the card was closed).
 * The money is back on the Stripe account, so it is no longer refunded, and
 * waits in À traiter. The Guest is not written to: a person has to find
 * another way to pay them back first.
 *
 * Counted once per refund, by the id of its line in the Journal, and from the
 * refund's own amount: Stripe does not document what becomes of the charge's.
 */
export async function handleRefundFailed(refund: Stripe.Refund) {
	const paymentIntentId = idOf(refund.payment_intent);
	const chargeId = idOf(refund.charge);
	const ids = [
		...(paymentIntentId ? [eq(payments.stripePaymentIntentId, paymentIntentId)] : []),
		...(chargeId ? [eq(payments.stripeChargeId, chargeId)] : []),
	];
	const payment = ids.length > 0 ? await db.query.payments.findFirst({ where: or(...ids) }) : null;
	if (!payment) {
		logger.warn({ refundId: refund.id, paymentIntentId, chargeId }, 'Failed refund of an unknown Payment');
		return;
	}

	await db.transaction(async (tx: typeof db) => {
		const [now] = await tx.select().from(payments).where(eq(payments.id, payment.id)).for('update');
		const reason = refund.failure_reason ?? 'unknown';
		const counted = await tx
			.insert(auditLog)
			.values({
				id: givenUpJournalId(refund.id),
				action: REFUND_FAILED_ACTION,
				entityType: 'reservation',
				entityId: payment.reservationId,
				metadata: { missing: refund.amount, reason, refundId: refund.id, by: 'stripe' },
			})
			.onConflictDoNothing()
			.returning({ id: auditLog.id });
		if (counted.length === 0) return;

		// A refund that was never recorded here is not taken away from the others.
		const wasRecorded = now.refundedAmount >= refund.amount;
		const refundedAmount = wasRecorded ? now.refundedAmount - refund.amount : now.refundedAmount;
		const previous = readRefundFailure(now.lastError);
		await tx
			.update(payments)
			.set({
				refundedAmount,
				status: refundedAmount > 0 ? 'partially_refunded' : 'succeeded',
				lastError: writeRefundFailure({
					target: targetAfter(previous, refundedAmount + refund.amount),
					code: reason,
					message: reason,
					// Every refund that is recorded here was announced.
					...(wasRecorded || previous?.guestWasTold ? { guestWasTold: true } : {}),
				}),
				updatedAt: new Date(),
			})
			.where(eq(payments.id, payment.id));
	});
}

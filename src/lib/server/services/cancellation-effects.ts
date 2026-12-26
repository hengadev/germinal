/**
 * What happens after a Reservation's cancellation has committed (security
 * audit, Module 2): the Stripe refund — never while a Seating row lock is
 * held, always with an idempotency key — and the waitlist and guest
 * notifications. Every cancel path (guest, Admin API, Admin detail page)
 * runs the Reservation transitions module's conditional cancel first and
 * these only if it won.
 */

import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { payments } from '../db/schema';
import { logger } from '#lib/server/logger.ts';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import type { RefundedReservationState } from '#lib/types/reservations.ts';
import { creditReservationGiftCardShare } from './gift-cards';

/** What the guest notifications need of a Reservation. */
export interface ReservationForNotification {
	id: string;
	guestEmail: string | null;
	guestName: string;
	guestPhone: string | null;
	notificationPreference: string;
	/** Issue 026: the language the Guest booked in; null is English. */
	locale: string | null;
	eventSession: {
		startTime: Date;
		// Titles are missing on an Event published unfinished (ADR 0008).
		event: { titleEn: string | null; titleFr?: string | null; timeZone: string };
	} & Parameters<typeof seatingTitle>[0];
}

/** What a refund needs of a payment. */
export interface PaymentForRefund {
	id: string;
	stripePaymentIntentId: string;
	currency: string;
	refundedAmount: number;
}

/**
 * Ask Stripe to give back `amount` of a payment, with an idempotency key, so
 * a retried call can't refund twice. Records the refund on the payment only
 * if nothing was recorded since `payment` was read: two calls racing with the
 * same key get the same Stripe refund, and only one adds it. `recorded` is
 * false for the other one, and when Stripe's own report (`handleRefund`) was
 * faster: the Guest has then been told. Throws when Stripe does not refund.
 */
export async function refundPayment(
	payment: PaymentForRefund,
	amount: number,
	idempotencyKey: string
): Promise<{ amount: number; currency: string; recorded: boolean }> {
	const { createRefund } = await import('./stripe');
	const refund = await createRefund(payment.stripePaymentIntentId, amount, { idempotencyKey });
	const recorded = await db
		.update(payments)
		.set({
			refundedAmount: sql`${payments.refundedAmount} + ${refund.amount}`,
			status: sql`CASE WHEN ${payments.refundedAmount} + ${refund.amount} >= ${payments.amount} THEN 'refunded'::payment_status ELSE 'partially_refunded'::payment_status END`,
			// Issue 042: a success clears any recorded refund failure, so the
			// « À traiter » alert disappears.
			lastError: null,
			updatedAt: new Date(),
		})
		.where(and(eq(payments.id, payment.id), eq(payments.refundedAmount, payment.refundedAmount)))
		.returning({ id: payments.id });
	return { amount: refund.amount, currency: payment.currency, recorded: recorded.length > 0 };
}

/**
 * Refund a cancelled Reservation's payment, after the cancellation has
 * committed (never under a Seating row lock). A Stripe failure is logged and
 * recorded on the payment for manual handling, and answers null.
 */
export async function refundAfterCancellation(
	payment: PaymentForRefund,
	amount: number,
	idempotencyKey: string
): Promise<{ amount: number; currency: string } | null> {
	try {
		return await refundPayment(payment, amount, idempotencyKey);
	} catch (error) {
		logger.error({ err: error, paymentId: payment.id }, 'Refund after cancellation failed; needs manual handling');
		await db
			.update(payments)
			.set({ lastError: `Refund failed: ${error instanceof Error ? error.message : String(error)}`, updatedAt: new Date() })
			.where(eq(payments.id, payment.id))
			.catch((err: unknown) => logger.error({ err }, 'Failed to record the refund failure'));
		return null;
	}
}

/** What a cancellation refund needs of a Reservation (issue 065). */
export interface ReservationForRefund {
	id: string;
	currency: string;
}

/**
 * Apply a cancellation refund across both shares of a Deposit (issue 065):
 * the gift card's share is credited back to the card first (once, however
 * often this runs), and Stripe refunds only the remainder — what Stripe
 * really charged. Returns the total refunded (card + Stripe), or null when
 * nothing went through (a Stripe failure is recorded on the payment for
 * manual handling; the card share already credited stays credited).
 */
export async function applyRefundWithGiftCard(
	reservation: ReservationForRefund,
	payment: PaymentForRefund | null,
	amount: number,
	idempotencyKey: string
): Promise<{ amount: number; currency: string } | null> {
	// The card's share first, capped at the amount refunded and at what was
	// not already credited back to the card.
	// In its own transaction: creditReservationGiftCardShare locks the
	// Reservation, so two refunds at once cannot credit the card twice.
	const cardShare = await db.transaction((tx: typeof db) =>
		creditReservationGiftCardShare(tx, reservation.id, amount)
	);
	const remainder = amount - cardShare;

	// A Reservation fully paid by card has no Payment row: nothing goes
	// through Stripe, the card credit is the whole refund.
	const stripeRefund =
		remainder > 0 && payment
			? await refundAfterCancellation(payment, remainder, idempotencyKey)
			: null;
	if (remainder > 0 && payment && !stripeRefund) return null;

	const total = cardShare + (stripeRefund?.amount ?? 0);
	return total > 0 ? { amount: total, currency: payment?.currency ?? reservation.currency } : null;
}

/** Tell the waitlist about seats a winning cancellation freed (best-effort). */
export async function notifyWaitlistOfFreedSeats(outcome: { eventSessionId: string; quantity: number; allowWaitlist: boolean }) {
	if (!outcome.allowWaitlist || outcome.quantity <= 0) return;
	try {
		const { notifyWaitlist } = await import('./waitlist');
		await notifyWaitlist(outcome.eventSessionId, outcome.quantity);
	} catch (error) {
		logger.error({ err: error }, '[Waitlist] Failed to notify');
	}
}

/**
 * Notify the guest of their cancellation, after the commit: a refund
 * notification if a refund went through, otherwise a plain cancellation
 * notification — by email, and by SMS if they opted in. Best-effort.
 */
export async function notifyGuestOfCancellation(
	reservation: ReservationForNotification,
	refund: { amount: number; currency: string } | null,
	options: {
		isPartialRefund?: boolean;
		/** A refund alone: what is said of the Reservation that stays. */
		reservationState?: RefundedReservationState;
	} = {}
) {
	const { eventSession } = reservation;
	const timeZone = eventSession.event.timeZone;
	// Issue 026: the email is written in the Guest's language, defaulting
	// to English when it is unknown (null).
	const lang = reservation.locale === 'fr' ? 'fr' : 'en';
	const eventTitle = (lang === 'fr' ? eventSession.event.titleFr || eventSession.event.titleEn : eventSession.event.titleEn) || '';
	const sessionTitle = seatingTitle(eventSession, lang, { timeZone });

	try {
		const email = await import('./email');
		if (refund) {
			await email.sendRefundEmail({
				guestEmail: reservation.guestEmail,
				guestName: reservation.guestName,
				eventTitle,
				sessionTitle,
				sessionStartTime: eventSession.startTime,
				timeZone,
				reservationId: reservation.id,
				amount: refund.amount,
				currency: refund.currency,
				isPartialRefund: options.isPartialRefund ?? false,
				reservationState: options.reservationState,
				locale: lang,
			});
		} else {
			await email.sendCancellationEmail({
				guestEmail: reservation.guestEmail,
				guestName: reservation.guestName,
				eventTitle,
				sessionTitle,
				sessionStartTime: eventSession.startTime,
				timeZone,
				reservationId: reservation.id,
				locale: lang,
			});
		}
	} catch (error) {
		logger.error({ err: error }, 'Failed to send cancellation email');
	}

	if (reservation.guestPhone && reservation.notificationPreference !== 'email') {
		try {
			const sms = await import('./sms');
			if (refund) {
				await sms.sendRefundSMS({
					phone: reservation.guestPhone,
					name: reservation.guestName,
					event: eventSession.event,
					amount: refund.amount,
					currency: refund.currency,
					reservationState: options.reservationState,
					locale: lang,
				});
			} else {
				await sms.sendCancellationSMS({
					phone: reservation.guestPhone,
					name: reservation.guestName,
					event: eventSession.event,
					sessionStartTime: eventSession.startTime,
					timeZone,
					locale: lang,
				});
			}
		} catch (error) {
			logger.error({ err: error }, 'Failed to send cancellation SMS');
		}
	}
}

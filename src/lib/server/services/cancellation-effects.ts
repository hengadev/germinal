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
import type { GiftCardRefusal } from '#lib/utils/deposit-refund.ts';
import { startRefund } from './deposit';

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

/** What was given back of a Deposit, and what could not be. */
export interface AppliedRefund {
	/** Really given back, on the gift card and through Stripe. */
	amount: number;
	/** The gift card's part of it. */
	giftCardAmount: number;
	/** What the gift card could not take: in À traiter, to give back by hand. */
	owedOtherwise: number;
	giftCardRefusal: GiftCardRefusal | null;
	currency: string;
}

/**
 * Give back `amount` of a cancelled Reservation's Deposit (issue 065): the
 * gift card first, up to what it paid, then Stripe for the rest. Null when
 * nothing went through, or when Stripe failed (recorded on the payment for
 * manual handling; what the gift card received stays on it).
 */
export async function applyRefundWithGiftCard(
	reservation: { id: string; currency: string },
	payment: PaymentForRefund | null,
	amount: number,
	idempotencyKey: string,
	options: {
		/** Who gives back; absent when the Guest cancels. */
		actorId?: string;
		/** See startRefund. */
		giftCardShareSeen?: number;
	} = {}
): Promise<AppliedRefund | null> {
	// In its own transaction, committed before Stripe is asked for anything.
	const shares = await db.transaction((tx: typeof db) =>
		startRefund(tx, {
			reservationId: reservation.id,
			amount,
			actorId: options.actorId ?? null,
			giftCardShareSeen: options.giftCardShareSeen,
		})
	);

	const stripeRefund =
		shares.bankCard > 0 && payment
			? await refundAfterCancellation(payment, shares.bankCard, idempotencyKey)
			: null;
	if (shares.bankCard > 0 && !stripeRefund) return null;

	const total = shares.giftCard + (stripeRefund?.amount ?? 0);
	if (total === 0 && shares.otherwise === 0) return null;
	return {
		amount: total,
		giftCardAmount: shares.giftCard,
		owedOtherwise: shares.otherwise,
		giftCardRefusal: shares.giftCardRefusal,
		currency: payment?.currency ?? reservation.currency,
	};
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
	given: {
		amount: number;
		/** The part that went back on a gift card, not through the bank. */
		giftCardAmount?: number;
		currency: string;
	} | null,
	options: {
		isPartialRefund?: boolean;
		/** A refund alone: what is said of the Reservation that stays. */
		reservationState?: RefundedReservationState;
	} = {}
) {
	// Nothing given back yet is nothing to announce.
	const refund = given && given.amount > 0 ? given : null;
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
				giftCardAmount: refund.giftCardAmount,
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
					giftCardAmount: refund.giftCardAmount,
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

/**
 * Cancelling a Reservation with the refund its Event's Refund Policy gives
 * (issue 028).
 *
 * - {@link getCancellationQuote}: what the admin cancel screen pre-fills —
 *   the refundable amount (Deposit paid minus anything already refunded),
 *   the policy's suggestion for a guest-requested cancellation and its
 *   reason in French, and the full refund of a Germinal cancellation.
 * - {@link cancelWithRefund}: cancels and refunds the amount the Admin
 *   confirmed (forced to the full refundable amount when Germinal cancels),
 *   through the existing paths: {@link processRefund} for a refund (partial
 *   or full; it also frees the seats) and {@link cancelReservation} when
 *   nothing is refunded.
 */

import { eq } from 'drizzle-orm';
import { db } from '../db';
import { reservations } from '../db/schema';
import { cancelReservationTransition } from './reservation-transitions';
import { notifyGuestOfCancellation, notifyWaitlistOfFreedSeats, applyRefundWithGiftCard } from './cancellation-effects';
import { depositPaid } from './deposit';
import { recordAuditLog } from './audit-log';
import { refundPolicyOf } from '#lib/utils/refund-policy.ts';
import {
	cancellationPreFill,
	guestCancellationTerms,
	type CancellationPreFill,
	type CancelledBy,
	type GuestCancellationTerms,
} from '#lib/utils/cancellation-refund.ts';
import { heldTotal, splitRefund, type GiftCardRefusal, type MissingRefund, type DoorCredit } from '#lib/utils/deposit-refund.ts';
import { cancelReservation, processRefund } from './reservations';

/** A cancellation refused for a reason the Admin can act on (French). */
export class CancellationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'CancellationError';
	}
}

export interface CancellationQuote extends CancellationPreFill {
	reservationId: string;
	status: string;
	currency: string;
	seatingStart: Date;
}

async function loadForCancellation(reservationId: string) {
	const reservation = await db.query.reservations.findFirst({
		where: eq(reservations.id, reservationId),
		with: {
			payment: true,
			eventSession: { with: { event: true } },
		},
	});
	if (!reservation) throw new CancellationError('Réservation introuvable');
	return reservation;
}

/** The cancel screen's pre-fill for a Reservation, as of `now`. */
export async function getCancellationQuote(reservationId: string, now: Date = new Date()): Promise<CancellationQuote> {
	const reservation = await loadForCancellation(reservationId);
	const seatingStart = reservation.eventSession.startTime;
	return {
		reservationId,
		status: reservation.status,
		currency: reservation.currency,
		seatingStart,
		...cancellationPreFill({
			policy: refundPolicyOf(reservation.eventSession.event),
			seatingStart,
			now,
			refundable: heldTotal((await depositPaid(db, reservationId)).held),
		}),
	};
}

export interface CancelWithRefundResult {
	cancelledBy: CancelledBy;
	/** What the policy suggested (null: manual policy, nothing suggested). */
	suggestedAmount: number | null;
	/** What was actually refunded, minor units. */
	appliedAmount: number;
	/** What a gift card could not take back: in À traiter, minor units. */
	owedOtherwise: number;
	giftCardRefusal: GiftCardRefusal | null;
	/** What went back on the gift cards used at the door. */
	door: DoorCredit | null;
	/** What Stripe did not give back: in À traiter. */
	missing: MissingRefund | null;
	refundable: number;
	currency: string;
}

/**
 * Cancel a Reservation and refund `amount` (minor units) of its Deposit.
 * - `cancelledBy: 'germinal'`: `amount` is ignored, the whole refundable
 *   amount is refunded;
 * - `cancelledBy: 'guest'`: `amount` (0 ≤ amount ≤ refundable) is what the
 *   Admin confirmed; when omitted, the policy's suggestion applies (refused
 *   for a manual policy, which suggests nothing).
 */
export async function cancelWithRefund(
	reservationId: string,
	options: { cancelledBy: CancelledBy; amount?: number; actorId?: string; now?: Date }
): Promise<CancelWithRefundResult> {
	const quote = await getCancellationQuote(reservationId, options.now);
	if (quote.status === 'cancelled') throw new CancellationError('Cette réservation est déjà annulée');
	if (quote.status === 'expired') throw new CancellationError('Cette réservation a expiré');

	const suggestedAmount = options.cancelledBy === 'germinal' ? quote.germinalAmount : quote.suggestedAmount;

	let amount: number;
	if (options.cancelledBy === 'germinal') {
		amount = quote.germinalAmount;
	} else if (options.amount !== undefined) {
		amount = options.amount;
	} else if (suggestedAmount !== null) {
		amount = suggestedAmount;
	} else {
		throw new CancellationError('Indiquez le montant à rembourser (politique manuelle)');
	}

	if (!Number.isInteger(amount) || amount < 0) {
		throw new CancellationError('Le montant à rembourser doit être positif ou nul');
	}
	if (amount > quote.refundable) {
		throw new CancellationError('Le montant à rembourser dépasse le montant remboursable');
	}

	let given = {
		amount: 0,
		owedOtherwise: 0,
		giftCardRefusal: null as GiftCardRefusal | null,
		missing: null as MissingRefund | null,
	};
	let door: DoorCredit | null;
	if (amount > 0) {
		const processed = await processRefund(reservationId, amount, { cancelling: true, actorId: options.actorId });
		given = processed.refund;
		door = processed.door;
	} else {
		door = (await cancelReservation(reservationId, options.actorId)).door;
	}

	return {
		cancelledBy: options.cancelledBy,
		suggestedAmount,
		appliedAmount: given.amount,
		owedOtherwise: given.owedOtherwise,
		giftCardRefusal: given.giftCardRefusal,
		missing: given.missing,
		door,
		refundable: quote.refundable,
		currency: quote.currency,
	};
}

/** The terms of a Guest's cancellation now, and the Deposit they apply to. */
async function guestTermsOf(reservationId: string, now: Date) {
	const reservation = await loadForCancellation(reservationId);
	const deposit = await depositPaid(db, reservationId);
	const terms = guestCancellationTerms({
		status: reservation.status,
		policy: refundPolicyOf(reservation.eventSession.event),
		seatingStart: reservation.eventSession.startTime,
		now,
		refundable: heldTotal(deposit.held),
	});
	return { reservation, deposit, terms };
}

/**
 * Whether the guest may cancel from their Ticket now, and the refund. What
 * their gift card can no longer take back is left out of the amount, and told
 * apart (`owedOtherwise`): nobody promises it to them.
 */
export async function getGuestCancellationTerms(
	reservationId: string,
	now: Date = new Date()
): Promise<GuestCancellationTerms & { currency: string; owedOtherwise: number }> {
	const { reservation, deposit, terms } = await guestTermsOf(reservationId, now);
	const { currency } = reservation;
	if (!terms.canCancel) return { ...terms, currency, owedOtherwise: 0 };
	const { giftCard, bankCard, otherwise } = splitRefund(deposit.held, terms.refundAmount);
	return { ...terms, refundAmount: giftCard + bankCard, currency, owedOtherwise: otherwise };
}

/**
 * A guest's self-service cancellation from their Ticket, for both kinds of
 * Refund Policy: the terms decide the refund (the full refundable amount
 * under a manual policy's 24-hour rule, the policy's amount otherwise).
 *
 * The cancellation is the Reservation transitions module's conditional
 * confirmed → cancelled: of several parallel requests exactly one wins and
 * restores capacity; the others are refused like any Reservation that is no
 * longer confirmed. Only the winner refunds — through the Stripe service,
 * after the commit, with an idempotency key derived from the Reservation —
 * and notifies the guest: a refund notification if a refund went through,
 * otherwise a plain cancellation one. What Stripe does not give back leaves
 * the Reservation cancelled and waits in À traiter.
 */
export async function cancelByGuest(
	reservationId: string,
	now: Date = new Date()
): Promise<{ refundAmount: number; currency: string }> {
	const { reservation, deposit, terms } = await guestTermsOf(reservationId, now);
	if (!terms.canCancel) throw new CancellationError(terms.reason);

	const outcome = await cancelReservationTransition(reservationId);
	if (!outcome.won) throw new CancellationError('Cette réservation n’est pas confirmée.');

	await notifyWaitlistOfFreedSeats(outcome);

	// The card's share is credited back to the card first, Stripe refunds
	// only the remainder (a fully card-paid Reservation has no Payment row).
	const refund =
		terms.refundAmount > 0
			? await applyRefundWithGiftCard(reservation, deposit.payment, terms.refundAmount, `guest-cancel-refund-${reservationId}`)
			: null;

	// What is left of the Deposit is kept on purpose: À traiter does not ask for it.
	await recordAuditLog({
		adminId: null,
		action: 'reservation.cancel',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: {
			by: 'guest',
			cancelledBy: 'guest',
			appliedAmount: refund?.amount ?? 0,
			...(refund?.owedOtherwise ? { owedOtherwise: refund.owedOtherwise } : {}),
			...(refund?.missing ? { missing: refund.missing.amount } : {}),
			refundable: heldTotal(deposit.held),
		},
	});

	await notifyGuestOfCancellation(reservation, refund);

	return { refundAmount: refund?.amount ?? 0, currency: reservation.currency };
}

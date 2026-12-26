/**
 * Giving money back for a Reservation that stays as it is: same seats, same
 * Balance, same Ticket. What cancels it is elsewhere: `processRefund`
 * (reservations.ts) and `cancelWithRefund` (cancellation.ts).
 */
import { createHash } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { payments, reservations } from '../db/schema';
import { logger } from '#lib/server/logger.ts';
import { refundableAmount } from '#lib/utils/cancellation-refund.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { recordAuditLog } from './audit-log';
import { notifyGuestOfCancellation, refundPayment } from './cancellation-effects';
import { creditReservationGiftCardShare, creditableGiftCardShare } from './gift-cards';

export type RefundResult =
	| { ok: true; message: string }
	| {
			ok: false;
			error: string;
			/** What can still be given back, when it is no longer what was shown. */
			refundable?: number;
			/** What was asked for and is still owed, when only a part of it was given back. */
			missing?: number;
	  };

/** Stripe's clear answers: no money left. After any other error, nobody knows. */
const REFUSALS = ['StripeInvalidRequestError', 'StripeCardError', 'StripePermissionError', 'StripeAuthenticationError'];
const isRefusal = (error: unknown) => REFUSALS.includes((error as { type?: string } | null)?.type ?? '');

/** The id of a refund's line in the Journal: asked for twice at the same moment, it is written once. */
function journalId(idempotencyKey: string): string {
	const hash = createHash('sha256').update(idempotencyKey).digest('hex');
	return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-');
}

/**
 * Give back `amount` (minor units) of what was paid online for a confirmed
 * Reservation: on its gift card first, then through Stripe.
 *
 * It is never paid twice. `refundableShown` is what could still be given back
 * on the screen of whoever asks: if less is left, someone was faster, or the
 * answer to a first request was lost. And until a refund is recorded, asking
 * for the same amount again is the same request for Stripe.
 */
export async function refundWithoutCancelling(input: {
	reservationId: string;
	amount: number;
	refundableShown: number;
	actorId: string;
	now?: Date;
}): Promise<RefundResult> {
	const { reservationId, amount, refundableShown, actorId, now = new Date() } = input;
	if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: 'Indiquez le montant à rembourser.' };

	const start = await db.transaction(async (tx: typeof db) => {
		// Two refunds of one Reservation wait for each other here.
		await tx.select({ id: reservations.id }).from(reservations).where(eq(reservations.id, reservationId)).for('update');
		const reservation = await tx.query.reservations.findFirst({
			where: eq(reservations.id, reservationId),
			with: { payment: true, eventSession: { with: { event: true } } },
		});
		if (!reservation) return { ok: false as const, error: 'Réservation introuvable.' };
		if (reservation.status === 'cancelled') return { ok: false as const, error: 'Cette réservation est déjà annulée.' };
		if (reservation.status !== 'confirmed') return { ok: false as const, error: 'Cette réservation n’est pas confirmée.' };

		const money = (cents: number) => formatCurrency(cents, reservation.currency, 'fr-FR');
		const refundable = refundableAmount(reservation.payment) + (await creditableGiftCardShare(tx, reservationId));
		const since = refundableShown - refundable;
		if (since === amount) {
			return { ok: true as const, message: `Ce remboursement de ${money(amount)} était déjà fait. La réservation reste valable.` };
		}
		if (since > 0) {
			const rest = refundable > 0 ? `Il reste ${money(refundable)} : vérifiez avant de recommencer.` : 'Il ne reste rien à rembourser.';
			return { ok: false as const, error: `${money(since)} viennent d’être remboursés. ${rest}`, refundable };
		}
		if (amount > refundable) return { ok: false as const, error: `Le maximum est de ${money(refundable)}.` };

		const onCard = await creditReservationGiftCardShare(tx, reservationId, amount);
		return { ok: null, reservation, money, refundable, onCard };
	});
	if (start.ok !== null) return start;

	const { reservation, money, refundable, onCard } = start;
	const { payment } = reservation;
	const byStripe = Math.min(amount - onCard, refundableAmount(payment));
	let refund: Awaited<ReturnType<typeof refundPayment>> | null = null;
	let refundLine: string | undefined;
	let failure: unknown = null;
	if (payment && byStripe > 0) {
		// The payment's last change is in the key: Stripe repeats its answer to a
		// known key for a day, so a refusal once recorded has to open another one.
		const key = `refund-${payment.id}-${payment.updatedAt.getTime()}-${byStripe}`;
		try {
			refund = await refundPayment(payment, byStripe, key);
			refundLine = journalId(key);
		} catch (error) {
			failure = error;
			logger.error({ err: error, reservationId, amount: byStripe }, 'Refund without cancelling failed');
			if (isRefusal(error)) await db.update(payments).set({ updatedAt: new Date() }).where(eq(payments.id, payment.id));
		}
	}

	const given = onCard + (refund?.amount ?? 0);
	const missing = amount - given;
	await recordAuditLog({
		id: refundLine,
		adminId: actorId,
		action: missing ? 'reservation.refund_failed' : 'reservation.refund',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: {
			amount: given,
			...(onCard ? { giftCardAmount: onCard } : {}),
			...(missing ? { missing, reason: failure instanceof Error ? failure.message : 'The gift card cannot be credited' } : {}),
		},
	});

	// What the Guest has not been told yet.
	const news = onCard + (refund?.recorded ? refund.amount : 0);
	if (news > 0) {
		await notifyGuestOfCancellation(
			reservation,
			{ amount: news, currency: reservation.currency },
			{ isPartialRefund: given < refundable, reservationState: reservation.eventSession.endTime <= now ? 'unmentioned' : 'valid' }
		);
	}

	if (!missing) return { ok: true, message: `${money(amount)} remboursés. La réservation reste valable.` };
	const ASK = 'prévenez un administrateur.';
	if (!given) {
		if (!failure) return { ok: false, error: `La carte cadeau ne peut plus être créditée. Rien n’a été rendu : ${ASK}` };
		return {
			ok: false,
			error: isRefusal(failure)
				? `Stripe a refusé le remboursement. Rien n’a été rendu : ${ASK}`
				: 'Stripe n’a pas répondu. Réessayez avec le même montant : il ne partira pas deux fois.',
		};
	}
	const rest = !failure
		? `La carte cadeau ne peut pas recevoir ${money(missing)} : ${ASK}`
		: isRefusal(failure)
			? `Stripe a refusé ${money(missing)} : ${ASK}`
			: `Stripe n’a pas répondu pour ${money(missing)} : réessayez.`;
	return {
		ok: false,
		error: `${money(given)} sont rendus${given === onCard ? ' sur la carte cadeau' : ''}. ${rest}`,
		refundable: refundable - given,
		missing,
	};
}

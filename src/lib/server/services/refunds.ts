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
import { formatCurrency } from '#lib/utils/currency.ts';
import { heldTotal, owedOtherwiseFr } from '#lib/utils/deposit-refund.ts';
import { recordAuditLog } from './audit-log';
import { notifyGuestOfCancellation, refundPayment } from './cancellation-effects';
import { depositPaid, startRefund } from './deposit';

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
 * Reservation: on its gift card first, then through Stripe. What the gift
 * card can no longer take goes to À traiter, to be given back by hand.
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
			with: { eventSession: { with: { event: true } } },
		});
		if (!reservation) return { ok: false as const, error: 'Réservation introuvable.' };
		if (reservation.status === 'cancelled') return { ok: false as const, error: 'Cette réservation est déjà annulée.' };
		if (reservation.status !== 'confirmed') return { ok: false as const, error: 'Cette réservation n’est pas confirmée.' };

		const money = (cents: number) => formatCurrency(cents, reservation.currency, 'fr-FR');
		const { held, payment, owedOtherwise } = await depositPaid(tx, reservationId);
		const refundable = heldTotal(held);
		const since = refundableShown - refundable;
		if (since === amount) {
			// Whoever did not get the answer still has to read what is given back by hand.
			const done = owedOtherwise > 0 ? `enregistré. ${owedOtherwiseFr(held.giftCardRefusal, owedOtherwise, reservation.currency)}` : 'fait.';
			return { ok: true as const, message: `Ce remboursement de ${money(amount)} était déjà ${done} La réservation reste valable.` };
		}
		if (since > 0) {
			const rest = refundable > 0 ? `Il reste ${money(refundable)} : vérifiez avant de recommencer.` : 'Il ne reste rien à rembourser.';
			return { ok: false as const, error: `${money(since)} viennent d’être remboursés. ${rest}`, refundable };
		}
		if (amount > refundable) return { ok: false as const, error: `Le maximum est de ${money(refundable)}.` };

		const shares = await startRefund(tx, { reservationId, amount, actorId });
		return { ok: null, reservation, payment, money, refundable, shares };
	});
	if (start.ok !== null) return start;

	const { reservation, payment, money, refundable, shares } = start;
	const { giftCard: onCard, bankCard: byStripe, otherwise } = shares;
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
	const missing = amount - given - otherwise;
	// What is to be given back otherwise has its own line already.
	if (given > 0 || missing > 0) {
		await recordAuditLog({
			id: refundLine,
			adminId: actorId,
			action: missing ? 'reservation.refund_failed' : 'reservation.refund',
			entityType: 'reservation',
			entityId: reservationId,
			metadata: {
				amount: given,
				...(onCard ? { giftCardAmount: onCard } : {}),
				...(missing ? { missing, reason: failure instanceof Error ? failure.message : String(failure) } : {}),
			},
		});
	}

	// What the Guest has not been told yet.
	const news = onCard + (refund?.recorded ? refund.amount : 0);
	if (news > 0) {
		await notifyGuestOfCancellation(
			reservation,
			{ amount: news, giftCardAmount: onCard, currency: reservation.currency },
			{ isPartialRefund: given < refundable, reservationState: reservation.eventSession.endTime <= now ? 'unmentioned' : 'valid' }
		);
	}

	const owed = otherwise > 0 ? `${owedOtherwiseFr(shares.giftCardRefusal, otherwise, reservation.currency)} ` : '';
	if (!missing) {
		return { ok: true, message: `${given > 0 ? `${money(given)} remboursés. ` : ''}${owed}La réservation reste valable.` };
	}
	const ASK = 'prévenez un administrateur.';
	if (!given) {
		const error = isRefusal(failure)
			? `Stripe a refusé le remboursement. Rien n’a été rendu : ${ASK}`
			: 'Stripe n’a pas répondu. Réessayez avec le même montant : il ne partira pas deux fois.';
		// The amount that is still possible changed only if a part went to À traiter.
		return owed ? { ok: false, error: `${owed}${error}`, refundable: refundable - otherwise, missing } : { ok: false, error };
	}
	const rest = isRefusal(failure)
		? `Stripe a refusé ${money(missing)} : ${ASK}`
		: `Stripe n’a pas répondu pour ${money(missing)} : réessayez.`;
	return {
		ok: false,
		error: `${owed}${money(given)} sont rendus${given === onCard ? ' sur la carte cadeau' : ''}. ${rest}`,
		refundable: refundable - given - otherwise,
		missing,
	};
}

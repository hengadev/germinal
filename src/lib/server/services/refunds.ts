/**
 * Giving money back for a Reservation that stays as it is. Confirmed, it
 * keeps its seats, its Balance and its Ticket; cancelled or expired, it is
 * given what it is still owed. What cancels it is elsewhere: `processRefund`
 * (reservations.ts) and `cancelWithRefund` (cancellation.ts).
 */
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { payments, reservations } from '../db/schema';
import { formatCurrency } from '#lib/utils/currency.ts';
import { heldTotal, owedOtherwiseFr, splitRefund, type RefundReader } from '#lib/utils/deposit-refund.ts';
import type { RefundedReservationState } from '#lib/types/reservations.ts';
import { recordAuditLog } from './audit-log';
import { notifyGuestOfCancellation, refundAfterCancellation } from './cancellation-effects';
import { depositPaid, startRefund } from './deposit';
import {
	isAlreadyRefunded,
	journalId,
	keepRequest,
	recordWhatStripeGave,
	refundFailureFr,
	unansweredRequest,
} from './refund-failure';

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

/** The Reservations that money can be given back for, and that stay as they are. */
export const REFUNDABLE_STATUSES = ['confirmed', 'cancelled', 'expired'] as const;
export type RefundableStatus = (typeof REFUNDABLE_STATUSES)[number];

const loadReservation = (runner: typeof db, reservationId: string) =>
	runner.query.reservations.findFirst({
		where: eq(reservations.id, reservationId),
		with: { eventSession: { with: { event: true } } },
	});
type Loaded = NonNullable<Awaited<ReturnType<typeof loadReservation>>>;

/** Sentences one after the other, without those that have nothing to say. */
const say = (...sentences: (string | false)[]) => sentences.filter(Boolean).join(' ');

/** What the Guest is told of their Reservation: it stands, or says nothing once the evening is over. */
const stateToTell = ({ status, eventSession }: Loaded, now: Date): RefundedReservationState | undefined =>
	status !== 'confirmed' ? undefined : eventSession.endTime <= now ? 'unmentioned' : 'valid';

const stripeGave = (cents: number, currency: string) =>
	`Stripe avait déjà rendu ${formatCurrency(cents, currency, 'fr-FR')} : c’est noté.`;

/**
 * A request that Stripe left without an answer: ask it whether the money
 * left, before asking for any. It repeats its answer to a known key for a day
 * only; later, the same request would send the money again. Null when nothing
 * more is known.
 */
async function findUnansweredRefund(reservationId: string, actorId: string, now: Date): Promise<RefundResult | null> {
	const [payment] = await db.select().from(payments).where(eq(payments.reservationId, reservationId));
	const asked = payment ? unansweredRequest(payment) : null;
	if (!payment || !asked) return null;
	const found = await recordWhatStripeGave(payment);
	const reservation = found > 0 ? await loadReservation(db, reservationId) : null;
	if (!reservation) return null;

	await recordAuditLog({
		// The line of that request, had it been answered.
		id: journalId(asked.key),
		adminId: actorId,
		action: 'reservation.refund',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: { amount: found },
	});
	// Nobody has told the Guest yet.
	await notifyGuestOfCancellation(
		reservation,
		{ amount: found, currency: payment.currency },
		{
			isPartialRefund: payment.refundedAmount + found < payment.amount,
			reservationState: stateToTell(reservation, now),
		}
	);
	return { ok: true, message: stripeGave(found, payment.currency) };
}

/**
 * Give back `amount` (minor units) of what was paid online for a Reservation:
 * on its gift card first, then through Stripe. What the gift card can no
 * longer take, and what Stripe does not give back, goes to À traiter.
 *
 * It is never paid twice. `refundableShown` is what could still be given back
 * on the screen of whoever asks: if less is left, someone was faster, or the
 * answer to a first request was lost. And until a refund is recorded, asking
 * for the same amount again is the same request for Stripe, and another
 * amount has to wait.
 */
export async function refundWithoutCancelling(input: {
	reservationId: string;
	amount: number;
	refundableShown: number;
	/** What the Reservation is on that screen: it has to be true still. */
	statusShown?: RefundableStatus;
	actorId: string;
	/** Who reads the answer. */
	reader?: RefundReader;
	now?: Date;
}): Promise<RefundResult> {
	const { reservationId, amount, refundableShown, statusShown = 'confirmed', actorId, reader = 'staff', now = new Date() } = input;
	if (!Number.isInteger(amount) || amount <= 0) return { ok: false, error: 'Indiquez le montant à rembourser.' };

	const found = await findUnansweredRefund(reservationId, actorId, now);
	if (found) return found;

	const start = await db.transaction(async (tx: typeof db) => {
		// Two refunds of one Reservation wait for each other here.
		await tx.select({ id: reservations.id }).from(reservations).where(eq(reservations.id, reservationId)).for('update');
		await tx.select({ id: payments.id }).from(payments).where(eq(payments.reservationId, reservationId)).for('update');
		const reservation = await loadReservation(tx, reservationId);
		if (!reservation) return { ok: false as const, error: 'Réservation introuvable.' };
		if (reservation.status !== statusShown) {
			const since: Partial<Record<typeof reservation.status, string>> = {
				cancelled: 'Cette réservation est déjà annulée.',
				confirmed: 'Cette réservation a été confirmée entre-temps : vérifiez avant de rembourser.',
			};
			return { ok: false as const, error: since[reservation.status] ?? 'Cette réservation n’est pas confirmée.' };
		}

		const money = (cents: number) => formatCurrency(cents, reservation.currency, 'fr-FR');
		const stays = statusShown === 'confirmed' && 'La réservation reste valable.';
		const { held, payment, owedOtherwise } = await depositPaid(tx, reservationId);
		const refundable = heldTotal(held);
		const since = refundableShown - refundable;
		if (since === amount) {
			// Whoever did not get the answer still has to read what is given back by hand.
			const done = owedOtherwise > 0 ? `enregistré. ${owedOtherwiseFr(held.giftCardRefusal, owedOtherwise, reservation.currency)}` : 'fait.';
			return { ok: true as const, message: say(`Ce remboursement de ${money(amount)} était déjà ${done}`, stays) };
		}
		if (since > 0) {
			const rest = refundable > 0 ? `Il reste ${money(refundable)} : vérifiez avant de recommencer.` : 'Il ne reste rien à rembourser.';
			return { ok: false as const, error: `${money(since)} viennent d’être remboursés. ${rest}`, refundable };
		}
		if (amount > refundable) return { ok: false as const, error: `Le maximum est de ${money(refundable)}.` };

		const { bankCard } = splitRefund(held, amount);
		const asked = payment ? unansweredRequest(payment) : null;
		if (asked && bankCard > 0 && asked.amount !== bankCard) {
			return {
				ok: false as const,
				error: `Stripe n’a pas encore répondu pour ${money(asked.amount)}. Redemandez d’abord ${money(held.giftCard + asked.amount)} : ils ne partiront pas deux fois.`,
			};
		}

		const shares = await startRefund(tx, { reservationId, amount, actorId });
		const key = payment
			? await keepRequest(tx, payment, { bankCard: shares.bankCard, elsewhere: shares.giftCard + shares.otherwise })
			: null;
		return { ok: null, reservation, payment, money, stays, refundable, shares, key };
	});
	if (start.ok !== null) return start;

	const { reservation, payment, money, stays, refundable, shares, key } = start;
	const { giftCard: onCard, bankCard, otherwise } = shares;
	const asked = payment && key && bankCard > 0 ? await refundAfterCancellation(payment, bankCard, key, actorId) : null;
	const byStripe = asked?.amount ?? 0;
	const given = onCard + byStripe;
	const missing = asked?.missing ?? null;

	// What is missing, or is to be given back otherwise, has its own line already.
	if (given > 0) {
		await recordAuditLog({
			id: key && byStripe > 0 ? journalId(key) : undefined,
			adminId: actorId,
			action: 'reservation.refund',
			entityType: 'reservation',
			entityId: reservationId,
			metadata: { amount: given, ...(onCard ? { giftCardAmount: onCard } : {}) },
		});
	}

	// What the Guest has not been told yet.
	const news = onCard + (asked?.recorded ? byStripe : 0);
	if (news > 0) {
		await notifyGuestOfCancellation(
			reservation,
			{ amount: news, giftCardAmount: onCard, currency: reservation.currency },
			{ isPartialRefund: given < refundable, reservationState: stateToTell(reservation, now) }
		);
	}

	const owed = otherwise > 0 && owedOtherwiseFr(shares.giftCardRefusal, otherwise, reservation.currency);
	if (!missing) {
		return { ok: true, message: say(given > 0 && `${money(given)} remboursés.`, owed, stays) };
	}

	if (payment && isAlreadyRefunded(asked?.error)) {
		const noted = await recordWhatStripeGave(payment);
		if (noted > 0) {
			await recordAuditLog({
				adminId: actorId,
				action: 'reservation.refunded_by_stripe',
				entityType: 'reservation',
				entityId: reservationId,
				metadata: { amount: noted },
			});
			const onGiftCard = onCard > 0 && `${money(onCard)} remboursés sur la carte cadeau.`;
			return { ok: true, message: say(onGiftCard, owed, stripeGave(noted, reservation.currency)) };
		}
	}

	if (!given) {
		const error = missing.refused
			? `Stripe a refusé le remboursement. Rien n’a été rendu : ${whatNext(reader, asked?.error)}`
			: 'Stripe n’a pas répondu. Réessayez avec le même montant : il ne partira pas deux fois.';
		// The amount that is still possible changed only if a part went to À traiter.
		return owed ? { ok: false, error: say(owed, error), refundable: refundable - otherwise, missing: missing.amount } : { ok: false, error };
	}
	const rest = missing.refused
		? `Stripe a refusé ${money(missing.amount)} : ${whatNext(reader, asked?.error)}`
		: `Stripe n’a pas répondu pour ${money(missing.amount)} : réessayez.`;
	return {
		ok: false,
		error: say(owed, `${money(given)} sont rendus sur la carte cadeau.`, rest),
		refundable: refundable - given - otherwise,
		missing: missing.amount,
	};
}

/** After a refusal: the Staff cannot finish; an Admin needs the reason. */
function whatNext(reader: RefundReader, error: unknown): string {
	if (reader === 'staff') return 'prévenez un administrateur.';
	const { code = null, message = '' } = (error ?? {}) as { code?: string | null; message?: string };
	const { reason, stripeSays } = refundFailureFr({ target: null, code, message });
	return stripeSays ? 'le détail est dans À traiter.' : `${reason[0].toLowerCase()}${reason.slice(1)}.`;
}

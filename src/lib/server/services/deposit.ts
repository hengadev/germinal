/**
 * What a Guest paid online for a Reservation, whatever the means: the bank
 * card (its Payment) and the gift card (the ledger's 'booking' line). Every
 * screen that shows a Deposit, and every path that gives it back, reads it
 * here. The 'door' lines of the ledger are something else: the Balance, paid
 * on site (balance.ts).
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { auditLog, giftCardLedger, giftCards, payments, reservations } from '../db/schema';
import { refundableAmount } from '#lib/utils/cancellation-refund.ts';
import { splitRefund, type DepositHeld, type GiftCardRefusal, type RefundShares } from '#lib/utils/deposit-refund.ts';
import { creditReservationGiftCardShare } from './gift-cards';

type Payment = typeof payments.$inferSelect;

export interface DepositPaid {
	/** Paid online, whatever was given back since. */
	paid: number;
	/** What can still be given back. */
	held: DepositHeld;
	/** Already given back on the gift card. */
	giftCardRefunded: number;
	/** Already in À traiter: someone gives it back by hand, the app no longer does. */
	owedOtherwise: number;
	/** What a bank card paid; null when a gift card paid everything, or nobody. */
	payment: Payment | null;
}

/** The Journal's action, and the key of its details, that À traiter reads. */
export const OWED_OTHERWISE_ACTION = 'reservation.refund_failed';
export const owedOtherwiseCents = sql<number>`coalesce(sum((${auditLog.metadata}->>'owedOtherwise')::int), 0)::int`;

/** The Deposits of several Reservations, by id. */
export async function depositsPaid(
	runner: typeof db,
	reservationIds: string[]
): Promise<Map<string, DepositPaid>> {
	const deposits = new Map<string, DepositPaid>();
	if (reservationIds.length === 0) return deposits;

	const rows: { id: string; giftCardAmount: number; payment: Payment | null }[] = await runner
		.select({ id: reservations.id, giftCardAmount: reservations.giftCardAmount, payment: payments })
		.from(reservations)
		.leftJoin(payments, eq(payments.reservationId, reservations.id))
		.where(inArray(reservations.id, reservationIds));

	const byGiftCard = rows.filter((row) => row.giftCardAmount > 0).map((row) => row.id);
	const lines: {
		reservationId: string | null;
		amount: number;
		reason: string;
		status: string;
		expiresAt: Date;
		room: number;
	}[] = byGiftCard.length
		? await runner
				.select({
					reservationId: giftCardLedger.reservationId,
					amount: giftCardLedger.amount,
					reason: giftCardLedger.reason,
					status: giftCards.status,
					expiresAt: giftCards.expiresAt,
					room: sql<number>`${giftCards.initialAmount} - ${giftCards.balance}`,
				})
				.from(giftCardLedger)
				.innerJoin(giftCards, eq(giftCardLedger.giftCardId, giftCards.id))
				.where(
					and(
						inArray(giftCardLedger.reservationId, byGiftCard),
						inArray(giftCardLedger.reason, ['booking', 'refund'])
					)
				)
		: [];
	const owed: { reservationId: string | null; cents: number }[] = byGiftCard.length
		? await runner
				.select({ reservationId: auditLog.entityId, cents: owedOtherwiseCents })
				.from(auditLog)
				.where(
					and(
						eq(auditLog.entityType, 'reservation'),
						eq(auditLog.action, OWED_OTHERWISE_ACTION),
						inArray(auditLog.entityId, byGiftCard)
					)
				)
				.groupBy(auditLog.entityId)
		: [];

	for (const { id, giftCardAmount, payment } of rows) {
		const own = lines.filter((line) => line.reservationId === id);
		const giftCardRefunded = own.reduce((sum, line) => (line.reason === 'refund' ? sum + line.amount : sum), 0);
		const owedOtherwise = owed.find((line) => line.reservationId === id)?.cents ?? 0;
		const share = Math.max(0, giftCardAmount - giftCardRefunded - owedOtherwise);

		const card = own.find((line) => line.reason === 'booking');
		let refusal: GiftCardRefusal | null = null;
		if (giftCardAmount > 0 && (!card || card.status === 'cancelled')) refusal = 'cancelled';
		else if (card && card.expiresAt.getTime() <= Date.now()) refusal = 'expired';
		const giftCard = refusal || !card ? 0 : Math.min(share, card.room);
		const lost = share - giftCard;

		const bankCard = refundableAmount(payment);
		deposits.set(id, {
			paid: bankCard + (payment?.refundedAmount ?? 0) + giftCardAmount,
			held: { giftCard, bankCard, lost, giftCardRefusal: refusal ?? (lost > 0 ? 'full' : null) },
			giftCardRefunded,
			owedOtherwise,
			payment,
		});
	}
	return deposits;
}

/** The Deposit of one Reservation. */
export async function depositPaid(runner: typeof db, reservationId: string): Promise<DepositPaid> {
	return (
		(await depositsPaid(runner, [reservationId])).get(reservationId) ?? {
			paid: 0,
			held: { giftCard: 0, bankCard: 0, lost: 0, giftCardRefusal: null },
			giftCardRefunded: 0,
			owedOtherwise: 0,
			payment: null,
		}
	);
}

/** Someone gave money back between the moment it was read and now. */
export class RefundedMeanwhile extends Error {
	constructor() {
		super('Un remboursement vient d’être fait : vérifiez le montant avant de recommencer.');
	}
}

/**
 * Begin to give back `amount` of a Deposit, in the caller's transaction: the
 * gift card gets its share at once, and what it can no longer take goes to
 * À traiter, in the same transaction, so that neither is done twice nor
 * forgotten. Answers what was really done, and what the caller has to ask
 * Stripe once this is committed.
 */
export async function startRefund(
	tx: typeof db,
	input: {
		reservationId: string;
		amount: number;
		/** Who gives back; null for a Guest who cancels. */
		actorId: string | null;
		/** The gift card's share when `amount` was chosen: anything else throws RefundedMeanwhile. */
		giftCardShareSeen?: number;
	}
): Promise<RefundShares & { giftCardRefusal: GiftCardRefusal | null }> {
	const { reservationId, amount, actorId, giftCardShareSeen } = input;
	// Two refunds of one Reservation wait for each other here.
	await tx.select({ id: reservations.id }).from(reservations).where(eq(reservations.id, reservationId)).for('update');
	const { held } = await depositPaid(tx, reservationId);
	if (giftCardShareSeen !== undefined && held.giftCard + held.lost !== giftCardShareSeen) throw new RefundedMeanwhile();

	const plan = splitRefund(held, amount);
	const giftCard = plan.giftCard > 0 ? await creditReservationGiftCardShare(tx, reservationId, plan.giftCard) : 0;
	const otherwise = plan.otherwise + plan.giftCard - giftCard;
	const giftCardRefusal = otherwise > 0 ? (held.giftCardRefusal ?? 'cancelled') : held.giftCardRefusal;
	if (otherwise > 0) {
		// Not recordAuditLog, which goes on without the line when it fails:
		// this one is how the money is remembered.
		await tx.insert(auditLog).values({
			adminId: actorId,
			action: OWED_OTHERWISE_ACTION,
			entityType: 'reservation',
			entityId: reservationId,
			metadata: { amount: 0, owedOtherwise: otherwise, giftCard: giftCardRefusal },
		});
	}
	return { giftCard, bankCard: plan.bankCard, otherwise, giftCardRefusal };
}

/**
 * What a Guest paid online for a Reservation, whatever the means: the bank
 * card (its Payment) and the gift card (the ledger's 'booking' line). Every
 * screen that shows a Deposit, and every path that gives it back, reads it
 * here. The 'door' lines of the ledger are something else: the Balance, paid
 * on site (balance.ts).
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { auditLog, giftCardLedger, giftCards, payments, reservations } from '../db/schema';
import { refundableAmount } from '#lib/utils/cancellation-refund.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { giftCardStillPays } from '#lib/utils/gift-card.ts';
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
	/** In À traiter: someone gives it back by hand, the app no longer does. */
	owedOtherwise: number;
	/**
	 * The same, with what was given back by hand since: never offered again.
	 * It only grows, so it tells one amount to give back from the next.
	 */
	owedOtherwiseEver: number;
	/** Given back by hand, as someone said it, oldest first. */
	givenOtherwise: { amount: number; at: Date }[];
	/**
	 * Refunds that Stripe refused and that someone closed (« C’est rendu »),
	 * oldest first. Given by another means (`otherwise`), the amount is no
	 * longer held; with nothing left to give back, it still is.
	 */
	refusedClosed: { amount: number; otherwise: boolean; at: Date }[];
	/** What a bank card paid; null when a gift card paid everything, or nobody. */
	payment: Payment | null;
}

/** The Journal's action, and the key of its details, that À traiter reads. */
export const OWED_OTHERWISE_ACTION = 'reservation.refund_failed';
/** The Journal's action once a person has given such an amount back. */
export const GIVEN_OTHERWISE_ACTION = 'reservation.given_otherwise';
/** The Journal's two ways of closing a refund that Stripe refused. */
export const REFUSED_GIVEN_OTHERWISE_ACTION = 'reservation.refund_given_otherwise';
export const REFUSED_NOTHING_OWED_ACTION = 'reservation.refund_dropped';

interface JournalLine {
	reservationId: string | null;
	action: string;
	metadata: unknown;
	at: Date;
}

/** The Journal's lines about money given back by hand, oldest first. */
async function moneyLines(runner: typeof db, reservationIds?: string[]): Promise<JournalLine[]> {
	return runner
		.select({
			reservationId: auditLog.entityId,
			action: auditLog.action,
			metadata: auditLog.metadata,
			at: auditLog.createdAt,
		})
		.from(auditLog)
		.where(
			and(
				eq(auditLog.entityType, 'reservation'),
				inArray(auditLog.action, [
					OWED_OTHERWISE_ACTION,
					GIVEN_OTHERWISE_ACTION,
					REFUSED_GIVEN_OTHERWISE_ACTION,
					REFUSED_NOTHING_OWED_ACTION,
				]),
				reservationIds ? inArray(auditLog.entityId, reservationIds) : undefined
			)
		)
		.orderBy(asc(auditLog.createdAt));
}

const amountOf = (metadata: unknown) => (metadata as { amount: number }).amount;
const sumOf = (amounts: { amount: number }[]) => amounts.reduce((sum, { amount }) => sum + amount, 0);

/** What the lines of one Reservation tell. */
function readMoneyLines(lines: JournalLine[]) {
	const owed = lines
		.filter((line) => line.action === OWED_OTHERWISE_ACTION)
		.map(({ metadata }) => metadata as { owedOtherwise?: number; giftCard?: GiftCardRefusal; door?: boolean } | null);
	const owedOtherwiseEver = owed.reduce((sum, line) => sum + (line?.owedOtherwise ?? 0), 0);
	// What a card paid at the door is no part of the Deposit: it takes nothing from its share.
	const ofTheDeposit = owed.reduce((sum, line) => (line?.door ? sum : sum + (line?.owedOtherwise ?? 0)), 0);
	const givenOtherwise = lines
		.filter((line) => line.action === GIVEN_OTHERWISE_ACTION)
		.map(({ metadata, at }) => ({ amount: amountOf(metadata), at }));
	const refusedClosed = lines
		.filter((line) => line.action === REFUSED_GIVEN_OTHERWISE_ACTION || line.action === REFUSED_NOTHING_OWED_ACTION)
		.map(({ action, metadata, at }) => ({
			amount: amountOf(metadata),
			otherwise: action === REFUSED_GIVEN_OTHERWISE_ACTION,
			at,
		}));

	// The amounts are closed oldest first: of what was given, the part that was of the Deposit.
	let left = sumOf(givenOtherwise);
	let depositGiven = 0;
	for (const line of owed) {
		const part = Math.min(line?.owedOtherwise ?? 0, left);
		left -= part;
		if (!line?.door) depositGiven += part;
	}

	return {
		owed,
		owedOtherwiseEver,
		ofTheDeposit,
		givenOtherwise,
		owedOtherwise: owedOtherwiseEver - sumOf(givenOtherwise),
		refusedClosed,
		/** Of the Deposit, what left by another means, by what had paid it. */
		byHand: { bankCard: sumOf(refusedClosed.filter((line) => line.otherwise)), giftCard: depositGiven },
	};
}

/**
 * What people gave back by hand of every Deposit, by Reservation id. One query
 * whatever is asked of it: such lines are rare.
 */
export async function depositsGivenByHand(): Promise<Map<string, { bankCard: number; giftCard: number }>> {
	const lines = new Map<string, JournalLine[]>();
	for (const line of await moneyLines(db)) {
		if (!line.reservationId) continue;
		const own = lines.get(line.reservationId);
		if (own) own.push(line);
		else lines.set(line.reservationId, [line]);
	}
	return new Map([...lines].map(([id, own]) => [id, readMoneyLines(own).byHand]));
}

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
	// Every Reservation: a card used at the door can leave money to give by hand too.
	const byHand = rows.length ? await moneyLines(runner, reservationIds) : [];

	for (const { id, giftCardAmount, payment } of rows) {
		const own = lines.filter((line) => line.reservationId === id);
		const giftCardRefunded = own.reduce((sum, line) => (line.reason === 'refund' ? sum + line.amount : sum), 0);
		const journal = readMoneyLines(byHand.filter((line) => line.reservationId === id));
		const { owed, owedOtherwise, owedOtherwiseEver, givenOtherwise, refusedClosed } = journal;
		const share = Math.max(0, giftCardAmount - giftCardRefunded - journal.ofTheDeposit);

		const card = own.find((line) => line.reason === 'booking');
		let refusal: GiftCardRefusal | null = null;
		if (giftCardAmount > 0 && (!card || card.status === 'cancelled')) refusal = 'cancelled';
		else if (card && !giftCardStillPays(card.expiresAt)) refusal = 'expired';
		const giftCard = refusal || !card ? 0 : Math.min(share, card.room);
		const lost = share - giftCard;

		const refundable = refundableAmount(payment);
		// Stripe does not know what was given by another means: it is not offered again.
		const bankCard = Math.max(0, refundable - journal.byHand.bankCard);
		deposits.set(id, {
			paid: refundable + (payment?.refundedAmount ?? 0) + giftCardAmount,
			held: {
				giftCard,
				bankCard,
				lost,
				giftCardRefusal: refusal ?? (lost > 0 ? 'full' : (owed.find((line) => line?.door)?.giftCard ?? null)),
			},
			giftCardRefunded,
			owedOtherwise,
			owedOtherwiseEver,
			givenOtherwise,
			refusedClosed,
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
			owedOtherwiseEver: 0,
			givenOtherwise: [],
			refusedClosed: [],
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
			metadata: { amount: 0, owedOtherwise: otherwise, giftCard: giftCardRefusal, ...(actorId ? {} : { by: 'guest' }) },
		});
	}
	return { giftCard, bankCard: plan.bankCard, otherwise, giftCardRefusal };
}

/**
 * Someone gave back by hand what a gift card could not take. `upTo` is the
 * `owedOtherwiseEver` of the screen: pressed twice, or by two people, it closes
 * the same amount once, and what became owed since stays.
 */
export async function recordGivenOtherwise(input: {
	reservationId: string;
	upTo: number;
	actorId: string;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
	const { reservationId, upTo, actorId } = input;
	return db.transaction(async (tx: typeof db) => {
		// The second of two people waits here, then finds it done.
		const [reservation] = await tx
			.select({ guestName: reservations.guestName, currency: reservations.currency })
			.from(reservations)
			.where(eq(reservations.id, reservationId))
			.for('update');
		if (!reservation) return { ok: false as const, error: 'Réservation introuvable.' };

		const { owedOtherwise, owedOtherwiseEver } = await depositPaid(tx, reservationId);
		if (!Number.isInteger(upTo) || upTo <= 0 || upTo > owedOtherwiseEver) {
			return { ok: false as const, error: 'Ce montant n’est pas à rendre. Rechargez la page.' };
		}
		const amount = upTo - (owedOtherwiseEver - owedOtherwise);
		if (amount <= 0) return { ok: true as const, message: 'C’était déjà noté.' };

		// Not recordAuditLog: without this line, the alert would come back.
		await tx.insert(auditLog).values({
			adminId: actorId,
			action: GIVEN_OTHERWISE_ACTION,
			entityType: 'reservation',
			entityId: reservationId,
			metadata: { amount },
		});
		return {
			ok: true as const,
			message: `${formatCurrency(amount, reservation.currency, 'fr-FR')} rendus à ${reservation.guestName} : c’est noté.`,
		};
	});
}

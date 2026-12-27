/**
 * Balance settlement (issue 019): Staff mark a party's Balance as settled
 * once it has been collected on the venue's terminal. Settling records
 * who, when and how much, so a party that changes afterwards only owes the
 * difference — never a payment method: the terminal's own report is the
 * accounting for money taken on site. Whoever has just settled it may undo
 * it for a minute. Every change is checked against
 * Staff access on the server, and safe under concurrency: the
 * Reservation's row is locked before it is read.
 */
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { auditLog, eventDays, eventServices, eventSessions, giftCardLedger, giftCards, reservations } from '../db/schema';
import type { StaffAccess } from '#lib/staff/access.ts';
import { balanceToCollect, type BalanceRevision, type PaidOnSite } from '#lib/utils/balance-due.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { recordAuditLog } from './audit-log';
import { OWED_OTHERWISE_ACTION } from './deposit';
import { doorPlans } from './door-payments';
import type { DoorCredit } from '#lib/utils/deposit-refund.ts';
import type { DayGuestList } from './day-guest-list';
import { creditGiftCard, findUsableGiftCard, redeemGiftCard } from './gift-cards';

export type BalanceResult = { ok: true } | { ok: false; error: string };

/** How long whoever has just settled a Balance may undo it, a wrong tap being seen at once. */
const OWN_UNDO_MS = 60_000;

/** What is left of that minute, in ms: 0 once it is over, null for anyone but the person who settled. */
function ownUndoLeft(
	settled: { balanceSettledAt: Date | null; balanceSettledBy: string | null; balanceSettledByPayment: boolean },
	actorId: string,
	now: Date
): number | null {
	if (!settled.balanceSettledAt || !settled.balanceSettledByPayment || settled.balanceSettledBy !== actorId) return null;
	return Math.max(0, settled.balanceSettledAt.getTime() + OWN_UNDO_MS - now.getTime());
}

/** Tells each party of the Day settled by this person how long they may still undo it. */
export async function withOwnUndo(access: StaffAccess, list: DayGuestList, actorId: string): Promise<DayGuestList> {
	if (!access.can('settle_balance')) return list;
	const parties = list.seatings.flatMap((seating) => seating.parties);
	const ids = parties.flatMap((party) => (party.id && party.balanceSettledAt ? [party.id] : []));
	if (ids.length === 0) return list;
	const rows = await db
		.select({
			id: reservations.id,
			balanceSettledAt: reservations.balanceSettledAt,
			balanceSettledBy: reservations.balanceSettledBy,
			balanceSettledByPayment: reservations.balanceSettledByPayment,
		})
		.from(reservations)
		.where(and(inArray(reservations.id, ids), eq(reservations.balanceSettledBy, actorId)));
	const now = new Date();
	const left = new Map<string, number | null>();
	for (const row of rows) left.set(row.id, ownUndoLeft(row, actorId, now));
	for (const party of parties) {
		const ms = party.id ? left.get(party.id) : null;
		if (ms != null) party.ownUndoLeft = ms;
	}
	return list;
}

/** Why a gift card cannot pay (issue 066), as the door says it. */
const GIFT_CARD_REFUSALS: Record<string, string> = {
	unknown: 'Carte cadeau inconnue.',
	cancelled: 'Carte cadeau annulée.',
	expired: 'Carte cadeau expirée.',
	empty: 'Carte cadeau sans solde.'
};

/**
 * What gift cards paid at the door for one Reservation, net of what was
 * credited back. Read it once the Reservation's row is locked, in a query
 * of its own: a subquery of the locking one would show the ledger as it
 * was before waiting for the lock.
 */
async function doorPaidSoFar(reservationId: string, tx: typeof db): Promise<number> {
	const [row] = await tx
		.select({ total: sql<string>`coalesce(-sum(${giftCardLedger.amount}), 0)` })
		.from(giftCardLedger)
		.where(
			sql`${giftCardLedger.reservationId} = ${reservationId} and ${giftCardLedger.reason} = 'door'`
		);
	return Number(row?.total ?? 0);
}

/** Record that what is due right now was collected on the terminal, on a
 * Reservation whose row the caller locked and checked. */
async function collectOnTerminal(
	tx: typeof db,
	input: {
		reservationId: string;
		actorId: string;
		party: {
			status: string;
			isComp: boolean;
			balanceAmount: number;
			balanceSettledAmount: number;
		};
		/** The amount the button named, when it names one. */
		shown?: { amount: number; currency: string };
	}
): Promise<BalanceResult> {
	const { reservationId, actorId, party, shown } = input;
	const giftCardPaidAtDoor = await doorPaidSoFar(reservationId, tx);
	const due = balanceToCollect({ ...party, giftCardPaidAtDoor });
	if (!due) {
		return { ok: false, error: 'Le solde de cette réservation est déjà réglé.' };
	}
	if (shown && shown.amount !== due) {
		const now = formatCurrency(due, shown.currency, 'fr-FR');
		return { ok: false, error: `Le montant a changé : ${now} restent à régler. Rien n’a été marqué.` };
	}
	await tx
		.update(reservations)
		.set({
			balanceSettledAt: new Date(),
			balanceSettledBy: actorId,
			balanceSettledByPayment: true,
			balanceSettledAmount: party.balanceSettledAmount + due,
			balanceKeptAmount: party.balanceSettledAmount,
			balanceKeptGiftCardAmount: giftCardPaidAtDoor,
			updatedAt: new Date(),
		})
		.where(eq(reservations.id, reservationId));

	await recordAuditLog({
		adminId: actorId,
		action: 'reservation.balance_settled',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: { reservationId, collected: due },
	});

	return { ok: true };
}

/** A gift card that cannot take back what it paid. Thrown, so the whole
 * transaction is undone: nothing is credited by halves. */
class GiftCardCreditRefused extends Error {}

/** For the transaction's `catch`: that refusal, in words. */
export function giftCardCreditRefusal(err: unknown): { ok: false; error: string } {
	if (err instanceof GiftCardCreditRefused) {
		return {
			ok: false,
			error: `La carte cadeau utilisée sur place ne peut pas être recréditée : ${err.message}`,
		};
	}
	throw err;
}

/**
 * Give back on the gift cards used at the door for a Reservation, up to
 * `amount`, the one used last first, in the caller's transaction and under
 * the Reservation's lock. The credit is a positive 'door' line: the 'door'
 * lines of a card add up to what it still paid, so nothing can be credited
 * twice.
 */
async function creditDoorGiftCards(
	tx: typeof db,
	input: { reservationId: string; actorId: string; amount: number }
): Promise<void> {
	const { reservationId, actorId } = input;
	const doorCards: { code: string; net: string }[] = await tx
		.select({
			code: giftCards.code,
			net: sql<string>`coalesce(sum(${giftCardLedger.amount}), 0)`
		})
		.from(giftCardLedger)
		.innerJoin(giftCards, eq(giftCardLedger.giftCardId, giftCards.id))
		.where(
			sql`${giftCardLedger.reservationId} = ${reservationId} and ${giftCardLedger.reason} = 'door'`
		)
		.groupBy(giftCards.code)
		.orderBy(desc(sql`max(${giftCardLedger.createdAt})`), asc(giftCards.code));
	let left = input.amount;
	const credits: { code: string; amount: number }[] = [];
	for (const card of doorCards) {
		const credit = Math.min(left, -Number(card.net));
		if (credit <= 0) continue;
		credits.push({ code: card.code, amount: credit });
		left -= credit;
	}
	// Each credit locks its card: in the same order for everyone, or two
	// Reservations paid with the same cards could wait for each other.
	credits.sort((a, b) => (a.code < b.code ? -1 : 1));
	for (const { code, amount } of credits) {
		const credited = await creditGiftCard(code, {
			amount,
			reason: 'door',
			reservationId,
			actorId,
			tx
		});
		if (!credited.ok) throw new GiftCardCreditRefused(credited.error);
	}
}

/**
 * A cancellation gives the gift cards used at the door what they paid, in its
 * transaction and under the Reservation's lock: once, since only one request
 * cancels. What a card can no longer take goes to À traiter; the cancellation
 * is not refused for it.
 */
export async function creditDoorOnCancel(
	tx: typeof db,
	reservationId: string,
	actorId: string | null
): Promise<DoorCredit | null> {
	const plan = (await doorPlans(tx, [reservationId], { lock: true })).get(reservationId);
	if (!plan) return null;
	for (const { code, amount } of plan.cards) {
		const credited = await creditGiftCard(code, { amount, reason: 'door', reservationId, actorId, tx });
		if (!credited.ok) throw new GiftCardCreditRefused(credited.error);
	}
	const { lost, giftCardRefusal } = plan.credit;
	if (lost > 0) {
		// Not recordAuditLog: without this line, the money would be forgotten.
		await tx.insert(auditLog).values({
			adminId: actorId,
			action: OWED_OTHERWISE_ACTION,
			entityType: 'reservation',
			entityId: reservationId,
			metadata: { amount: 0, owedOtherwise: lost, giftCard: giftCardRefusal, door: true },
		});
	}
	return plan.credit;
}

/**
 * Bring what was paid on site in line with a new Balance: the gift cards
 * get back what they over-paid, and the returned columns go in the same
 * update as the new Balance. The caller holds the Reservation's lock, and
 * catches a refused card outside its transaction (giftCardCreditRefusal).
 */
export async function applyBalanceRevision(
	tx: typeof db,
	input: {
		reservationId: string;
		actorId: string;
		revision: BalanceRevision;
		balanceSettledAt: Date | null;
		now: Date;
	}
): Promise<{
	balanceSettledAmount: number;
	balanceKeptAmount?: number;
	balanceKeptGiftCardAmount?: number;
	balanceSettledAt?: Date | null;
	balanceSettledBy?: string | null;
	balanceSettledByPayment?: boolean;
}> {
	const { reservationId, actorId, revision, balanceSettledAt, now } = input;
	if (revision.giftCardCredit > 0) {
		await creditDoorGiftCards(tx, { reservationId, actorId, amount: revision.giftCardCredit });
	}
	const { balanceSettledAmount } = revision;
	// Something is owed again: no longer settled, but the amount stays, and a
	// wrong tap on what comes next is undone down to it.
	if (revision.toCollect > 0) {
		return {
			balanceSettledAmount,
			balanceSettledAt: null,
			balanceSettledBy: null,
			...(balanceSettledAt === null
				? {}
				: { balanceKeptAmount: balanceSettledAmount, balanceKeptGiftCardAmount: revision.alreadyPaid - balanceSettledAmount }),
		};
	}
	// What was paid now covers the whole Balance: one settlement again, by
	// whoever made the change. Without it, nobody could undo it any more. Not
	// their payment: only the permission to correct a mistake undoes it.
	const covered = {
		balanceSettledAmount,
		balanceSettledByPayment: false,
		balanceKeptAmount: 0,
		balanceKeptGiftCardAmount: 0,
	};
	const stillPaid = revision.alreadyPaid - revision.giftCardCredit - revision.toGiveBack;
	if (balanceSettledAt === null && stillPaid > 0) {
		return { ...covered, balanceSettledAt: now, balanceSettledBy: actorId };
	}
	return covered;
}

/** What was paid on site for a Reservation whose row the caller locked. */
export async function paidOnSiteOf(
	tx: typeof db,
	reservationId: string,
	party: { balanceSettledAmount: number }
): Promise<PaidOnSite> {
	return {
		balanceSettledAmount: party.balanceSettledAmount,
		giftCardPaidAtDoor: await doorPaidSoFar(reservationId, tx),
	};
}

/**
 * Mark a Reservation's Balance as settled, attributed to the actor.
 * Refuses it, with a French message, when the actor lacks the permission,
 * the Reservation isn't confirmed, belongs to another Event or another
 * Day than the one under way, has no Balance due, or is already settled.
 */
export async function settleBalance(input: {
	access: StaffAccess;
	eventId: string;
	reservationId: string;
	actorId: string;
}): Promise<BalanceResult> {
	const { access, eventId, reservationId, actorId } = input;

	if (!access.can('settle_balance')) {
		return { ok: false, error: "Vous n'avez pas la permission de régler un solde." };
	}

	return db.transaction(async (tx: typeof db) => {
		// Lock the Reservation's row so two simultaneous settlements or an
		// undo cannot interleave.
		const [party] = await tx
			.select({
				status: reservations.status,
				isComp: reservations.isComp,
				balanceAmount: reservations.balanceAmount,
				balanceSettledAmount: reservations.balanceSettledAmount,
				eventId: eventSessions.eventId,
				day: eventDays.date,
			})
			.from(reservations)
			.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
			.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.where(eq(reservations.id, reservationId))
			.for('update', { of: reservations });

		if (!party || party.eventId !== eventId) {
			return { ok: false as const, error: 'Réservation introuvable.' };
		}
		if (party.status !== 'confirmed') {
			return { ok: false as const, error: 'Cette réservation n’est pas confirmée.' };
		}
		if (access.day === null || String(party.day) !== access.day) {
			return {
				ok: false as const,
				error: "Cette réservation n'est pas pour le jour en cours.",
			};
		}
		if (party.isComp || party.balanceAmount <= 0) {
			return {
				ok: false as const,
				error: 'Cette réservation n’a pas de solde à régler.',
			};
		}

		return collectOnTerminal(tx, { reservationId, actorId, party });
	});
}

/**
 * Mark a Reservation's Balance as settled from the Admin back office
 * (issue 044). Same rules and same audit entry as the Staff portal's
 * settleBalance, minus the Staff permission and current-Day checks, which
 * only make sense on the Staff portal.
 */
export async function settleBalanceAsAdmin(input: {
	reservationId: string;
	actorId: string;
	/** What the Admin read on the button, in cents: another amount due, nothing is written. */
	amountShown?: number;
}): Promise<BalanceResult> {
	const { reservationId, actorId, amountShown } = input;

	return db.transaction(async (tx: typeof db) => {
		const [party] = await tx
			.select({
				status: reservations.status,
				isComp: reservations.isComp,
				balanceAmount: reservations.balanceAmount,
				balanceSettledAmount: reservations.balanceSettledAmount,
				currency: reservations.currency
			})
			.from(reservations)
			.where(eq(reservations.id, reservationId))
			.for('update', { of: reservations });

		if (!party) {
			return { ok: false as const, error: 'Réservation introuvable.' };
		}
		if (party.status !== 'confirmed') {
			return { ok: false as const, error: 'Cette réservation n’est pas confirmée.' };
		}
		if (party.isComp || party.balanceAmount <= 0) {
			return { ok: false as const, error: 'Cette réservation n’a pas de solde à régler.' };
		}

		const shown = amountShown === undefined ? undefined : { amount: amountShown, currency: party.currency };
		return collectOnTerminal(tx, { reservationId, actorId, party, shown });
	});
}

/** What a gift card paid toward the Balance: how much was applied, what
 * is left on the card, and what — if anything — still has to be paid on
 * the venue's terminal. */
export type GiftCardSettlementResult =
	| {
			ok: true;
			/** Cents taken from the card this time. */
			applied: number;
			/** The card's balance afterwards. */
			cardBalanceLeft: number;
			/** Still owed on the terminal after this redemption. */
			remainder: number;
			/** True when nothing is owed anymore and the Balance is settled. */
			settled: boolean;
	  }
	| { ok: false; error: string };

/**
 * Settle a Balance — or part of it — with a gift card at the door (issue
 * 066). Same permission and checks as settleBalance, plus the card's
 * own usability: the card is redeemed for the smaller of what is still
 * owed and its balance, reason 'door', linked to the Reservation. The
 * Balance is only marked settled once nothing is owed anymore;
 * balanceAmount itself never changes. Gift cards are EUR only.
 */
export async function settleBalanceWithGiftCard(input: {
	access: StaffAccess;
	eventId: string;
	reservationId: string;
	actorId: string;
	code: string;
}): Promise<GiftCardSettlementResult> {
	const { access, eventId, reservationId, actorId, code } = input;

	if (!access.can('settle_balance')) {
		return { ok: false, error: "Vous n'avez pas la permission de régler un solde." };
	}

	return db.transaction(async (tx: typeof db) => {
		// Lock the Reservation's row: like settleBalance, so a redemption
		// can never interleave with a settlement or an undo.
		const [party] = await tx
			.select({
				status: reservations.status,
				isComp: reservations.isComp,
				balanceAmount: reservations.balanceAmount,
				currency: reservations.currency,
				balanceSettledAmount: reservations.balanceSettledAmount,
				eventId: eventSessions.eventId,
				day: eventDays.date
			})
			.from(reservations)
			.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
			.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.where(eq(reservations.id, reservationId))
			.for('update', { of: reservations });

		if (!party || party.eventId !== eventId) {
			return { ok: false as const, error: 'Réservation introuvable.' };
		}
		if (party.status !== 'confirmed') {
			return { ok: false as const, error: 'Cette réservation n’est pas confirmée.' };
		}
		if (access.day === null || String(party.day) !== access.day) {
			return {
				ok: false as const,
				error: "Cette réservation n'est pas pour le jour en cours."
			};
		}
		if (party.isComp || party.balanceAmount <= 0) {
			return {
				ok: false as const,
				error: 'Cette réservation n’a pas de solde à régler.'
			};
		}
		if (party.currency !== 'EUR') {
			return {
				ok: false as const,
				error: 'Les cartes cadeau sont en euros : elles ne peuvent pas régler ce solde.'
			};
		}

		const giftCardPaidAtDoor = await doorPaidSoFar(reservationId, tx);
		const owed = balanceToCollect({ ...party, giftCardPaidAtDoor });
		if (!owed) {
			return { ok: false as const, error: 'Le solde de cette réservation est déjà réglé.' };
		}

		const found = await findUsableGiftCard(code, tx);
		if (!found.ok) {
			return { ok: false as const, error: GIFT_CARD_REFUSALS[found.reason] ?? 'Carte cadeau inconnue.' };
		}

		const applied = Math.min(owed, found.card.balance);
		const redeemed = await redeemGiftCard(found.card.code, {
			amount: applied,
			reason: 'door',
			reservationId,
			actorId,
			tx
		});
		if (!redeemed.ok) {
			return { ok: false as const, error: redeemed.error };
		}

		const remainder = owed - applied;
		const settled = remainder === 0;
		if (settled) {
			await tx
				.update(reservations)
				.set({
					balanceSettledAt: new Date(),
					balanceSettledBy: actorId,
					balanceSettledByPayment: true,
					balanceKeptAmount: party.balanceSettledAmount,
					balanceKeptGiftCardAmount: giftCardPaidAtDoor,
					updatedAt: new Date(),
				})
				.where(eq(reservations.id, reservationId));
		}

		await recordAuditLog({
			adminId: actorId,
			action: settled
				? 'reservation.balance_settled'
				: 'reservation.balance_gift_card_redeemed',
			entityType: 'reservation',
			entityId: reservationId,
			metadata: { reservationId, applied, remainder }
		});

		return {
			ok: true as const,
			applied,
			cardBalanceLeft: redeemed.card.balance,
			remainder,
			settled
		};
	});
}

/** A cancellation has said what goes back, on the gift cards and by hand: undoing the
 * settlement as well would give some of it twice. */
const NOT_CONFIRMED = {
	ok: false as const,
	error: 'Cette réservation n’est plus confirmée : son règlement ne change plus.',
};

/** Clear a settlement and credit the gift cards it used, on a Reservation
 * whose row the caller locked and checked. */
async function undoSettlement(
	tx: typeof db,
	input: {
		reservationId: string;
		actorId: string;
		party: { balanceSettledAmount: number; balanceKeptAmount: number; balanceKeptGiftCardAmount: number };
	}
): Promise<BalanceResult> {
	const { reservationId, actorId, party } = input;
	// The gift cards of this settlement get back what they still paid, once.
	const creditedBack = Math.max(0, (await doorPaidSoFar(reservationId, tx)) - party.balanceKeptGiftCardAmount);
	await creditDoorGiftCards(tx, { reservationId, actorId, amount: creditedBack });

	await tx
		.update(reservations)
		.set({
			balanceSettledAt: null,
			balanceSettledBy: null,
			balanceSettledByPayment: false,
			balanceSettledAmount: party.balanceKeptAmount,
			updatedAt: new Date(),
		})
		.where(eq(reservations.id, reservationId));

	await recordAuditLog({
		adminId: actorId,
		action: 'reservation.balance_settled_undo',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: {
			reservationId,
			collected: party.balanceSettledAmount - party.balanceKeptAmount,
			giftCardCreditedBack: creditedBack,
		},
	});

	return { ok: true };
}

/**
 * Undo a settlement: who, when and how much are cleared. Requires the
 * "correct a mistake" permission (Admins hold every permission), except for
 * a minute from whoever has just settled it. The gift cards it redeemed at
 * the door are credited back — net of earlier credits, once — in the same
 * transaction (issue 066). What had been paid on site before it, on the
 * terminal or with a gift card, is not part of it, and stays.
 */
export async function undoSettleBalance(input: {
	access: StaffAccess;
	eventId: string;
	reservationId: string;
	actorId: string;
	now?: Date;
}): Promise<BalanceResult> {
	const { access, eventId, reservationId, actorId } = input;

	const refused = { ok: false as const, error: "Vous n'avez pas la permission de corriger une erreur." };
	const canCorrect = access.can('correct_mistake');
	if (!canCorrect && !access.can('settle_balance')) return refused;

	return db.transaction(async (tx: typeof db) => {
		const [party] = await tx
			.select({
				eventId: eventSessions.eventId,
				day: eventDays.date,
				status: reservations.status,
				balanceSettledAt: reservations.balanceSettledAt,
				balanceSettledBy: reservations.balanceSettledBy,
				balanceSettledByPayment: reservations.balanceSettledByPayment,
				balanceSettledAmount: reservations.balanceSettledAmount,
				balanceKeptAmount: reservations.balanceKeptAmount,
				balanceKeptGiftCardAmount: reservations.balanceKeptGiftCardAmount,
			})
			.from(reservations)
			.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
			.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.where(eq(reservations.id, reservationId))
			.for('update', { of: reservations });

		if (!party || party.eventId !== eventId) {
			return { ok: false as const, error: 'Réservation introuvable.' };
		}
		// Corrections stay on the Day under way, like the actions they undo.
		if (access.day === null || String(party.day) !== access.day) {
			return { ok: false as const, error: "Cette réservation n'est pas pour le jour en cours." };
		}
		if (party.status !== 'confirmed') return NOT_CONFIRMED;
		if (party.balanceSettledAt === null) {
			return { ok: false as const, error: 'Le solde de cette réservation n’est pas réglé.' };
		}
		if (!canCorrect) {
			// The hour is read under the lock: what waited for it may come too late.
			const left = ownUndoLeft(party, actorId, input.now ?? new Date());
			if (left === null) return refused;
			if (left === 0) {
				return {
					ok: false as const,
					error: 'Plus d’une minute a passé : il faut maintenant la permission de corriger une erreur.',
				};
			}
		}

		return undoSettlement(tx, { reservationId, actorId, party });
	}).catch(giftCardCreditRefusal);
}

/**
 * Undo a settlement from the Admin back office, whenever it was made.
 * `settledAt` is the settlement on the Admin's screen: another one, made
 * since, is not undone in its place.
 */
export async function undoSettleBalanceAsAdmin(input: {
	reservationId: string;
	settledAt: Date;
	actorId: string;
}): Promise<BalanceResult | { ok: false; error: string; outdated: true }> {
	const { reservationId, settledAt, actorId } = input;

	return db.transaction(async (tx: typeof db) => {
		const [party] = await tx
			.select({
				status: reservations.status,
				balanceSettledAt: reservations.balanceSettledAt,
				balanceSettledAmount: reservations.balanceSettledAmount,
				balanceKeptAmount: reservations.balanceKeptAmount,
				balanceKeptGiftCardAmount: reservations.balanceKeptGiftCardAmount,
			})
			.from(reservations)
			.where(eq(reservations.id, reservationId))
			.for('update');

		if (!party) {
			return { ok: false as const, error: 'Réservation introuvable.' };
		}
		if (party.status !== 'confirmed') return { ...NOT_CONFIRMED, outdated: true as const };
		if (party.balanceSettledAt === null) {
			return { ok: false as const, error: 'Ce règlement était déjà annulé.', outdated: true as const };
		}
		if (party.balanceSettledAt.getTime() !== settledAt.getTime()) {
			return { ok: false as const, error: 'Le solde a été réglé de nouveau depuis : vérifiez avant de l’annuler.', outdated: true as const };
		}

		return undoSettlement(tx, { reservationId, actorId, party });
	}).catch(giftCardCreditRefusal);
}

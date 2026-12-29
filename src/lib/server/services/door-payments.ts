import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { db } from '../db';
import { giftCardLedger, giftCards } from '../db/schema';
import type { DoorCredit, GiftCardRefusal } from '#lib/utils/deposit-refund.ts';
import { giftCardStillPays } from '#lib/utils/gift-card.ts';

/**
 * What gift cards paid at the door for each Reservation, in minor units: the
 * net of the ledger's 'door' lines (negative when used, positive when
 * credited back). To select next to the columns of `reservations`.
 *
 * The outer column is written by hand: in a query on one table, Drizzle drops
 * the table's name, and a bare "id" would be the ledger's own.
 */
export const giftCardPaidAtDoor = sql<number>`(
	select coalesce(-sum(l.amount), 0)::int
	from gift_card_ledger l
	where l.reservation_id = reservations.id and l.reason = 'door'
)`;

/** What a cancellation credits back on the cards used at the door for one Reservation. */
export interface DoorPlan {
	credit: DoorCredit;
	/** Card by card, in the order in which to lock them. Codes stay on the server. */
	cards: { code: string; amount: number }[];
}

/**
 * What cancelling would do with what gift cards paid at the door: read by the
 * sheets before, and by the cancellation itself, which asks for the cards to
 * stay locked. Reservations where no card paid are absent.
 */
export async function doorPlans(
	runner: typeof db,
	reservationIds: string[],
	options: { lock?: boolean } = {}
): Promise<Map<string, DoorPlan>> {
	const plans = new Map<string, DoorPlan>();
	if (reservationIds.length === 0) return plans;

	const used = and(inArray(giftCardLedger.reservationId, reservationIds), eq(giftCardLedger.reason, 'door'));
	const query = runner
		.select()
		.from(giftCards)
		.where(inArray(giftCards.id, runner.select({ id: giftCardLedger.giftCardId }).from(giftCardLedger).where(used)))
		.orderBy(asc(giftCards.code));
	const cards: (typeof giftCards.$inferSelect)[] = await (options.lock ? query.for('update') : query);
	if (cards.length === 0) return plans;
	// Read once the cards are locked: the ledger as it is then.
	const paid: { reservationId: string | null; giftCardId: string; cents: number }[] = await runner
		.select({
			reservationId: giftCardLedger.reservationId,
			giftCardId: giftCardLedger.giftCardId,
			cents: sql<number>`(-sum(${giftCardLedger.amount}))::int`,
		})
		.from(giftCardLedger)
		.where(used)
		.groupBy(giftCardLedger.reservationId, giftCardLedger.giftCardId);

	for (const card of cards) {
		const refusal: GiftCardRefusal | null =
			card.status === 'cancelled' ? 'cancelled' : giftCardStillPays(card.expiresAt) ? null : 'expired';
		for (const line of paid) {
			if (!line.reservationId || line.giftCardId !== card.id || line.cents <= 0) continue;
			const plan = plans.get(line.reservationId) ?? { credit: { giftCard: 0, lost: 0, giftCardRefusal: null }, cards: [] };
			const amount = refusal ? 0 : Math.min(line.cents, card.initialAmount - card.balance);
			if (amount > 0) plan.cards.push({ code: card.code, amount });
			plan.credit.giftCard += amount;
			if (amount < line.cents) {
				plan.credit.lost += line.cents - amount;
				plan.credit.giftCardRefusal = refusal ?? 'full';
			}
			plans.set(line.reservationId, plan);
		}
	}
	return plans;
}

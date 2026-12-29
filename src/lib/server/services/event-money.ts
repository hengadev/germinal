/**
 * The money of the Events: the one rule that Bilan, the tab « Bilan » of an
 * Event, Analytiques and their files read, and the first page and the Clients.
 *
 * What a Guest paid online is what was received, less what was given back,
 * taken off once:
 * - the bank card: the amount of its Payment, once it went through, less its
 *   `refunded_amount`;
 * - the gift card: `gift_card_amount`, what it paid when the booking was made,
 *   less what was put back on the card since, the ledger's 'refund' lines. Only
 *   once the Reservation was sold, that is confirmed or cancelled: an expired
 *   one gave its card everything back, and one under way may still do so.
 *
 * What a Guest paid on site is the Balance: on the terminal, and with gift cards
 * at the door (the ledger's 'door' lines, never part of `gift_card_amount`).
 *
 * A cancelled Reservation keeps the Deposit that was not given back: it is money
 * received. What it had paid on site was given back, and does not count.
 *
 * The sale of a gift card is not the money of an Event: what it pays is, on the
 * Event where it is used. Two currencies are never added up.
 */
import { and, eq, gt, gte, inArray, sql } from 'drizzle-orm';
import { sumByCurrency, type CurrencyAmount } from '#lib/utils/analytics.ts';
import type { CurrencyMoney } from '#lib/utils/bilan.ts';
import { db } from '../db';
import { events, eventSessions, payments, reservations } from '../db/schema';
import { giftCardPaidAtDoor } from './door-payments';

type PaymentStatus = (typeof payments.$inferSelect)['status'];

/** What was asked for one Reservation online, on a bank card, a gift card or both: one order. */
export interface OnlinePayment {
	reservationId: string;
	reservationStatus: (typeof reservations.$inferSelect)['status'];
	places: number;
	eventId: string;
	eventTitle: string;
	date: Date;
	currency: string;
	status: PaymentStatus;
	/** What was asked. */
	amount: number;
	/** What came in: 0 until the payment goes through. */
	received: number;
	givenBack: number;
}

/** What is left of a payment. */
export const keptOf = (payment: Pick<OnlinePayment, 'received' | 'givenBack'>) => payment.received - payment.givenBack;

/** The statuses of a Payment that brought money in, whatever was given back since. */
const WENT_THROUGH: PaymentStatus[] = ['succeeded', 'partially_refunded', 'refunded'];

type Asked = Omit<OnlinePayment, 'received' | 'givenBack'>;

/** The rule for the bank card. `status` is the one of the Payment. */
export function paidByBankCard(asked: Asked, refundedAmount: number): OnlinePayment {
	const wentThrough = WENT_THROUGH.includes(asked.status);
	return withStatus({ ...asked, received: wentThrough ? asked.amount : 0, givenBack: wentThrough ? refundedAmount : 0 });
}

/** Given back in full, in part or not at all: said by the amounts, whatever paid them. */
function withStatus(payment: OnlinePayment): OnlinePayment {
	if (payment.received === 0) return payment;
	const status = payment.givenBack === 0 ? 'succeeded' : keptOf(payment) > 0 ? 'partially_refunded' : 'refunded';
	return { ...payment, status };
}

/** What was put back on the gift card that paid online. The outer column is written by hand, as in door-payments. */
const putBackOnGiftCard = sql<number>`(
	select coalesce(sum(l.amount), 0)::int
	from gift_card_ledger l
	where l.reservation_id = reservations.id and l.reason = 'refund'
)`;

/** Every payment asked online, for some Events or Reservations, or since a date: two queries, however many. */
export async function onlinePayments(
	only: { eventIds?: string[]; reservationIds?: string[]; since?: Date | null } = {}
): Promise<OnlinePayment[]> {
	const { eventIds, reservationIds, since } = only;
	const ofThese = and(
		eventIds ? inArray(eventSessions.eventId, eventIds) : undefined,
		reservationIds ? inArray(reservations.id, reservationIds) : undefined
	);
	const booking = {
		reservationId: reservations.id,
		reservationStatus: reservations.status,
		places: reservations.quantity,
		eventId: events.id,
		titleFr: events.titleFr,
		titleEn: events.titleEn,
	};
	const [byBankCard, byGiftCard] = await Promise.all([
		db
			.select({
				...booking,
				date: payments.createdAt,
				currency: payments.currency,
				status: payments.status,
				amount: payments.amount,
				refundedAmount: payments.refundedAmount,
			})
			.from(payments)
			.innerJoin(reservations, eq(reservations.id, payments.reservationId))
			.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
			.innerJoin(events, eq(events.id, eventSessions.eventId))
			.where(and(ofThese, since ? gte(payments.createdAt, since) : undefined)),
		db
			.select({
				...booking,
				// The gift card pays in the transaction that makes the Reservation.
				date: reservations.createdAt,
				currency: reservations.currency,
				amount: reservations.giftCardAmount,
				putBack: putBackOnGiftCard,
			})
			.from(reservations)
			.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
			.innerJoin(events, eq(events.id, eventSessions.eventId))
			.where(
				and(
					ofThese,
					gt(reservations.giftCardAmount, 0),
					inArray(reservations.status, ['confirmed', 'cancelled']),
					since ? gte(reservations.createdAt, since) : undefined
				)
			),
	]);

	// Missing on an Event published unfinished (ADR 0008).
	const titleOf = (row: { titleFr: string | null; titleEn: string | null }) => row.titleFr ?? row.titleEn ?? 'Sans titre';
	const all = byBankCard.map(({ titleFr, titleEn, refundedAmount, ...asked }) =>
		paidByBankCard({ ...asked, eventTitle: titleOf({ titleFr, titleEn }) }, refundedAmount)
	);
	const received = new Map<string, number>();
	all.forEach((payment, index) => {
		if (payment.received > 0) received.set(payment.reservationId, index);
	});
	for (const { titleFr, titleEn, putBack, ...paid } of byGiftCard) {
		const index = received.get(paid.reservationId);
		const card = index === undefined ? undefined : all[index];
		if (index !== undefined && card && card.currency === paid.currency) {
			// Both paid the same booking: one order, not two.
			all[index] = withStatus({
				...card,
				amount: card.amount + paid.amount,
				received: card.received + paid.amount,
				givenBack: card.givenBack + putBack,
			});
		} else {
			all.push(withStatus({ ...paid, eventTitle: titleOf({ titleFr, titleEn }), status: 'succeeded', received: paid.amount, givenBack: putBack }));
		}
	}
	return all;
}

/** What was paid on site, to sum over confirmed Reservations only. */
const paidOnSiteSql = sql`${reservations.balanceSettledAmount} + ${giftCardPaidAtDoor}`;

/**
 * What was paid for each Reservation, online less what was given back and on
 * site, by currency. No entry for one that never received anything.
 */
export async function paidByReservation(reservationIds?: string[]): Promise<Map<string, CurrencyAmount[]>> {
	const [online, onSite] = await Promise.all([
		onlinePayments({ reservationIds }),
		db
			.select({
				reservationId: reservations.id,
				currency: reservations.currency,
				collected: sql<number>`(${paidOnSiteSql})::int`,
			})
			.from(reservations)
			.where(
				and(
					reservationIds ? inArray(reservations.id, reservationIds) : undefined,
					eq(reservations.status, 'confirmed'),
					sql`${paidOnSiteSql} > 0`
				)
			),
	]);
	const parts = [
		...online
			.filter((payment) => payment.received > 0)
			.map((payment) => ({ reservationId: payment.reservationId, currency: payment.currency, amount: keptOf(payment) })),
		...onSite.map(({ reservationId, currency, collected }) => ({ reservationId, currency, amount: collected })),
	];
	const byReservation = new Map<string, typeof parts>();
	for (const part of parts) {
		const list = byReservation.get(part.reservationId);
		if (list) list.push(part);
		else byReservation.set(part.reservationId, [part]);
	}
	return new Map([...byReservation].map(([id, list]) => [id, sumByCurrency(list, (part) => part.amount)]));
}

/** The money of several Events, by id: one entry per currency, none for an Event without money. */
export async function moneyOfEvents(eventIds: string[]): Promise<Map<string, CurrencyMoney[]>> {
	const byEvent = new Map<string, CurrencyMoney[]>();
	if (eventIds.length === 0) return byEvent;
	const [online, onSite] = await Promise.all([
		onlinePayments({ eventIds }),
		db
			.select({
				eventId: eventSessions.eventId,
				currency: reservations.currency,
				collected: sql<number>`coalesce(sum(${paidOnSiteSql}), 0)::int`,
			})
			.from(reservations)
			.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
			.where(and(inArray(eventSessions.eventId, eventIds), eq(reservations.status, 'confirmed')))
			.groupBy(eventSessions.eventId, reservations.currency),
	]);

	const moneyIn = (eventId: string, currency: string): CurrencyMoney => {
		const list = byEvent.get(eventId) ?? [];
		byEvent.set(eventId, list);
		let money = list.find((m) => m.currency === currency);
		if (!money) {
			money = { currency, depositsKept: 0, refunds: 0, balancesCollected: 0 };
			list.push(money);
		}
		return money;
	};
	for (const payment of online) {
		if (payment.received === 0) continue;
		const money = moneyIn(payment.eventId, payment.currency);
		money.depositsKept += keptOf(payment);
		money.refunds += payment.givenBack;
	}
	for (const { eventId, currency, collected } of onSite) {
		if (collected > 0) moneyIn(eventId, currency).balancesCollected += collected;
	}
	for (const list of byEvent.values()) list.sort((a, b) => a.currency.localeCompare(b.currency));
	return byEvent;
}

/** The money of one Event. */
export async function getEventMoney(eventId: string): Promise<CurrencyMoney[]> {
	return (await moneyOfEvents([eventId])).get(eventId) ?? [];
}

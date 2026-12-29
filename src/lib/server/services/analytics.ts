/**
 * The figures of Analytiques: what was paid online in a period, by the date of
 * the payment. The page and its file both read them here. What counts as money
 * is the rule of event-money, the same as in Bilan.
 */
import { and, eq, gte, sql } from 'drizzle-orm';
import { MOCK_EVENTS, MOCK_PAYMENTS, MOCK_RESERVATIONS, MOCK_SESSIONS } from '#lib/mock-data.ts';
import { env } from '#lib/server/env.ts';
import { RANGE_DAYS, type AnalyticsMetrics, type CurrencyAmount, type DateRange } from '#lib/utils/analytics.ts';
import { db } from '../db';
import { reservations } from '../db/schema';
import { keptOf, onlinePayments, paidByBankCard, type OnlinePayment } from './event-money';

/** One day in one currency. */
export interface DailyRevenue {
	/** 'YYYY-MM-DD'. */
	date: string;
	currency: string;
	revenue: number;
	payments: number;
}

/** One Event in one currency. */
export interface EventRevenue {
	eventId: string;
	eventTitle: string;
	currency: string;
	revenue: number;
	ticketsSold: number;
	payments: number;
	/** Next to the Event that brought the most in this currency, in percent. */
	share: number;
}

export interface PaymentStatusShare {
	status: string;
	count: number;
	amounts: CurrencyAmount[];
	/** Of the payments, in percent. */
	percentage: number;
}

export interface AnalyticsData {
	range: DateRange;
	/** The first and the last day of the period, 'YYYY-MM-DD'; null for no limit. */
	period: { from: string; to: string } | null;
	metrics: AnalyticsMetrics;
	dailyRevenue: DailyRevenue[];
	eventRevenue: EventRevenue[];
	paymentStatusBreakdown: PaymentStatusShare[];
}

const EVENTS_LISTED = 10;

const dayOfDate = (date: Date) => date.toISOString().slice(0, 10);

export async function getAnalytics(range: DateRange, now: Date = new Date()): Promise<AnalyticsData> {
	const days = RANGE_DAYS[range];
	const since = days === null ? null : new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
	// The mock data has no Comp.
	const [payments, comps] = env.USE_MOCK_DATA
		? [mockPayments(since), 0]
		: await Promise.all([onlinePayments({ since }), countComps(since)]);
	return {
		range,
		period: since && { from: dayOfDate(since), to: dayOfDate(now) },
		...summarize(payments, comps),
	};
}

/** Nobody pays for a Comp: counted apart, by the day it was made. */
async function countComps(since: Date | null): Promise<number> {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(reservations)
		.where(and(eq(reservations.isComp, true), since ? gte(reservations.createdAt, since) : undefined));
	return row?.count ?? 0;
}

/** The payments of the mock data: bank cards only. Those without a Reservation are left out, a real one always has one. */
function mockPayments(since: Date | null): OnlinePayment[] {
	return MOCK_PAYMENTS.flatMap((payment) => {
		const reservation = MOCK_RESERVATIONS.find((r) => r.id === payment.reservationId);
		const session = MOCK_SESSIONS.find((s) => s.id === reservation?.eventSessionId);
		const event = MOCK_EVENTS.find((e) => e.id === session?.eventId);
		const date = new Date(payment.createdAt);
		if (!reservation || !event || (since && date < since)) return [];
		return paidByBankCard(
			{
				reservationId: reservation.id,
				reservationStatus: reservation.status as OnlinePayment['reservationStatus'],
				places: reservation.quantity,
				eventId: event.id,
				eventTitle: event.titleFr ?? event.titleEn,
				date,
				currency: payment.currency,
				status: payment.status as OnlinePayment['status'],
				amount: payment.amount,
			},
			payment.refundedAmount
		);
	});
}

/** The sums of `amountOf` over some payments, one per currency. */
function sumByCurrency(payments: OnlinePayment[], amountOf: (payment: OnlinePayment) => number): CurrencyAmount[] {
	const sums = new Map<string, number>();
	for (const payment of payments) sums.set(payment.currency, (sums.get(payment.currency) ?? 0) + amountOf(payment));
	return [...sums]
		.map(([currency, amount]) => ({ currency, amount }))
		.sort((a, b) => a.currency.localeCompare(b.currency));
}

/** The payments that share a key, in the order in which they come. */
function groupBy(payments: OnlinePayment[], keyOf: (payment: OnlinePayment) => string): OnlinePayment[][] {
	const groups = new Map<string, OnlinePayment[]>();
	for (const payment of payments) {
		const key = keyOf(payment);
		const group = groups.get(key);
		if (group) group.push(payment);
		else groups.set(key, [payment]);
	}
	return [...groups.values()];
}

const sum = (payments: OnlinePayment[], of: (payment: OnlinePayment) => number) =>
	payments.reduce((total, payment) => total + of(payment), 0);

/** A cancelled Reservation leaves the Deposit it lost, not its places. */
const placesHeld = (payment: OnlinePayment) => (payment.reservationStatus === 'confirmed' ? payment.places : 0);

function summarize(payments: OnlinePayment[], compReservations: number): Omit<AnalyticsData, 'range' | 'period'> {
	const count = (status: OnlinePayment['status']) => payments.filter((payment) => payment.status === status).length;
	// Given back in full, a payment brings nothing: neither money, nor places, nor an order.
	const kept = payments.filter((payment) => keptOf(payment) > 0);
	const totalRevenue = sumByCurrency(kept, keptOf);

	const eventRevenue = totalRevenue.flatMap(({ currency }) => {
		const rows = groupBy(kept.filter((payment) => payment.currency === currency), (payment) => payment.eventId)
			.map((group) => ({
				eventId: group[0].eventId,
				eventTitle: group[0].eventTitle,
				currency,
				revenue: sum(group, keptOf),
				ticketsSold: sum(group, placesHeld),
				payments: group.length,
			}))
			.sort((a, b) => b.revenue - a.revenue)
			.slice(0, EVENTS_LISTED);
		return rows.map((row) => ({ ...row, share: (row.revenue / rows[0].revenue) * 100 }));
	});

	return {
		metrics: {
			totalRevenue,
			totalPayments: payments.length,
			successfulPayments: kept.length,
			failedPayments: count('failed'),
			refundedPayments: count('refunded'),
			successRate: payments.length > 0 ? (kept.length / payments.length) * 100 : 0,
			averageOrderValue: totalRevenue.map(({ currency, amount }) => ({
				currency,
				amount: amount / kept.filter((payment) => payment.currency === currency).length,
			})),
			totalTicketsSold: sum(kept, placesHeld),
			compReservations,
		},
		dailyRevenue: groupBy(kept, (payment) => `${dayOfDate(payment.date)} ${payment.currency}`)
			.map((group) => ({
				date: dayOfDate(group[0].date),
				currency: group[0].currency,
				revenue: sum(group, keptOf),
				payments: group.length,
			}))
			.sort((a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency)),
		eventRevenue,
		paymentStatusBreakdown: groupBy(payments, (payment) => payment.status).map((group) => ({
			status: group[0].status,
			count: group.length,
			amounts: sumByCurrency(group, (payment) => payment.amount),
			percentage: (group.length / payments.length) * 100,
		})),
	};
}

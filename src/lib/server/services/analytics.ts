/**
 * The figures of Analytiques over a period of Paris days: what was paid online,
 * by the date of the payment, and the Reservations confirmed in it. The page and
 * its file both read them here. What counts as money is the rule of
 * event-money, the same as in Bilan.
 */
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { and, eq, gte, sql } from 'drizzle-orm';
import { MOCK_EVENTS, MOCK_PAYMENTS, MOCK_RESERVATIONS, MOCK_SESSIONS } from '#lib/mock-data.ts';
import { env } from '#lib/server/env.ts';
import {
	percentShares,
	RANGE_DAYS,
	sumByCurrency,
	type AnalyticsMetrics,
	type CurrencyAmount,
	type DateRange,
} from '#lib/utils/analytics.ts';
import { DEFAULT_EVENT_TIME_ZONE, dayOf } from '#lib/utils/event-time.ts';
import { lastDays } from '#lib/utils/sales-days.ts';
import { db } from '../db';
import { eventSessions, reservations } from '../db/schema';
import { keptOf, onlinePayments, paidByBankCard, type OnlinePayment } from './event-money';

/** One day in one currency. */
export interface DailyRevenue {
	/** 'YYYY-MM-DD'. */
	date: string;
	currency: string;
	revenue: number;
	payments: number;
}

/** One Event in one currency, or all those after the first ten. */
export interface EventRevenue {
	/** Null for « Autres ». */
	eventId: string | null;
	eventTitle: string;
	/** In its currency; null for « Autres ». */
	rank: number | null;
	currency: string;
	revenue: number;
	/** Places of its confirmed Reservations of the period, Comps left out. */
	places: number;
	payments: number;
	/** Of what was paid online in this currency, in whole percents that add up to 100. */
	share: number;
}

/** The confirmed Reservations of one Event in one currency, Comps left out. */
interface Booked {
	eventId: string;
	currency: string;
	count: number;
	places: number;
	total: number;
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
	today: string;
	metrics: AnalyticsMetrics;
	dailyRevenue: DailyRevenue[];
	eventRevenue: EventRevenue[];
	paymentStatusBreakdown: PaymentStatusShare[];
}

const EVENTS_LISTED = 10;

const dayInParis = (date: Date) => dayOf(date, DEFAULT_EVENT_TIME_ZONE);

export async function getAnalytics(range: DateRange, now: Date = new Date()): Promise<AnalyticsData> {
	const length = RANGE_DAYS[range];
	const period = length === null ? null : lastDays(length, now);
	const since = period?.since ?? null;
	// The mock data has no Comp.
	const [payments, booked, comps] = env.USE_MOCK_DATA
		? [mockPayments(since), mockBooked(since), 0]
		: await Promise.all([onlinePayments({ since }), bookedReservations(since), countComps(since)]);
	return {
		range,
		period: period && { from: period.from, to: period.to },
		today: dayInParis(now),
		...summarize(payments, booked, comps),
	};
}

async function bookedReservations(since: Date | null): Promise<Booked[]> {
	return db
		.select({
			eventId: eventSessions.eventId,
			currency: reservations.currency,
			count: sql<number>`count(*)::int`,
			places: sql<number>`sum(${reservations.quantity})::int`,
			total: sql<number>`sum(${reservations.totalAmount})::int`,
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
		.where(
			and(
				eq(reservations.status, 'confirmed'),
				eq(reservations.isComp, false),
				since ? gte(reservations.confirmedAt, since) : undefined
			)
		)
		.groupBy(eventSessions.eventId, reservations.currency);
}

function mockBooked(since: Date | null): Booked[] {
	return MOCK_RESERVATIONS.flatMap((reservation) => {
		const session = MOCK_SESSIONS.find((s) => s.id === reservation.eventSessionId);
		if (reservation.status !== 'confirmed' || !session) return [];
		if (since && !(reservation.confirmedAt && new Date(reservation.confirmedAt) >= since)) return [];
		const { currency, quantity, totalAmount } = reservation;
		return { eventId: session.eventId, currency, count: 1, places: quantity, total: totalAmount };
	});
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
export function mockPayments(since: Date | null): OnlinePayment[] {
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
				eventTitle: adminEventTitle(event),
				date,
				currency: payment.currency,
				status: payment.status as OnlinePayment['status'],
				amount: payment.amount,
			},
			payment.refundedAmount
		);
	});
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

/** The first ten Events of a currency, then the others together, so that the parts add up to 100 %. */
function eventsOfCurrency(currency: string, payments: OnlinePayment[], booked: Booked[]): EventRevenue[] {
	const placesOf = (eventId: string) =>
		booked.filter((b) => b.eventId === eventId && b.currency === currency).reduce((total, b) => total + b.places, 0);
	const events = groupBy(payments, (payment) => payment.eventId)
		.map((group) => ({
			eventId: group[0].eventId,
			eventTitle: group[0].eventTitle,
			currency,
			revenue: sum(group, keptOf),
			places: placesOf(group[0].eventId),
			payments: group.length,
		}))
		.sort((a, b) => b.revenue - a.revenue);
	const rows: Omit<EventRevenue, 'share'>[] = events.slice(0, EVENTS_LISTED).map((row, index) => ({ ...row, rank: index + 1 }));
	const others = events.slice(EVENTS_LISTED);
	if (others.length > 0) {
		const total = (of: 'revenue' | 'places' | 'payments') => others.reduce((all, row) => all + row[of], 0);
		rows.push({
			eventId: null,
			eventTitle: 'Autres',
			rank: null,
			currency,
			revenue: total('revenue'),
			places: total('places'),
			payments: total('payments'),
		});
	}
	const shares = percentShares(rows.map((row) => row.revenue));
	return rows.map((row, index) => ({ ...row, share: shares[index] }));
}

function summarize(
	payments: OnlinePayment[],
	booked: Booked[],
	compReservations: number
): Omit<AnalyticsData, 'range' | 'period' | 'today'> {
	const count = (status: OnlinePayment['status']) => payments.filter((payment) => payment.status === status).length;
	// Given back in full, a payment brings nothing: neither money, nor an order.
	const kept = payments.filter((payment) => keptOf(payment) > 0);
	const paidOnline = sumByCurrency(kept, keptOf);
	const reservationCounts = new Map(sumByCurrency(booked, (b) => b.count).map((c) => [c.currency, c.amount]));

	return {
		metrics: {
			paidOnline,
			totalPayments: payments.length,
			successfulPayments: kept.length,
			failedPayments: count('failed'),
			refundedPayments: count('refunded'),
			averageReservation: sumByCurrency(booked, (b) => b.total).map(({ currency, amount }) => ({
				currency,
				amount: amount / (reservationCounts.get(currency) ?? 1),
			})),
			placesSold: booked.reduce((total, b) => total + b.places, 0),
			ticketsInOrders: sum(kept, placesHeld),
			compReservations,
		},
		dailyRevenue: groupBy(kept, (payment) => `${dayInParis(payment.date)} ${payment.currency}`)
			.map((group) => ({
				date: dayInParis(group[0].date),
				currency: group[0].currency,
				revenue: sum(group, keptOf),
				payments: group.length,
			}))
			.sort((a, b) => a.date.localeCompare(b.date) || a.currency.localeCompare(b.currency)),
		eventRevenue: paidOnline.flatMap(({ currency }) =>
			eventsOfCurrency(currency, kept.filter((payment) => payment.currency === currency), booked)
		),
		paymentStatusBreakdown: groupBy(payments, (payment) => payment.status).map((group) => ({
			status: group[0].status,
			count: group.length,
			amounts: sumByCurrency(group, (payment) => payment.amount),
			percentage: (group.length / payments.length) * 100,
		})),
	};
}

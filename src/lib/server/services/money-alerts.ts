// Issue 042 — « À traiter »: every Reservation whose money needs an Admin.
// A read-only service: each alert is computed from current data, so it
// disappears once its cause is fixed. Later issues add other kinds; keep
// one query per kind in moneyAlerts, and moneyAlertCounts just counts.

import { shownGuestName } from '#lib/utils/erased-guest.ts';
import { and, asc, eq, gt, gte, inArray, isNull, like, lt, notExists, notLike, or, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	auditLog,
	checkIns,
	disputes,
	events,
	eventDays,
	eventServices,
	eventSessions,
	payments,
	reservations
} from '../db/schema';
import { env } from '../env';
import { balanceToCollect } from '#lib/utils/balance-due.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { wallClockToInstant } from '#lib/utils/event-time.ts';
import { dateTime, PARIS } from '#lib/utils/french-dates.ts';
import { heldTotal, owedOtherwiseFr } from '#lib/utils/deposit-refund.ts';
import { depositsPaid, OWED_OTHERWISE_ACTION } from './deposit';
import { REFUND_FAILED, readRefundFailure, refundFailureFr, refundFailureOwed, type RefundFailure } from './refund-failure';
import { giftCardPaidAtDoor } from './door-payments';

/** The alert kinds, in display order. Later issues add kinds here. */
export type MoneyAlertKind =
	| 'refund_failed'
	| 'gift_card_lost'
	| 'paid_without_seat'
	| 'refunded_but_active'
	| 'dispute_open'
	| 'balance_unsettled';

export interface MoneyAlert {
	kind: MoneyAlertKind;
	reservationId: string;
	guestName: string;
	eventTitle: string;
	seatingStart: Date;
	/** The Event's clock, which the Seating is read on. */
	timeZone: string;
	/** Minor units of the amount still owed to the Guest. */
	amount: number;
	currency: string;
	detail: string;
	/** Stripe's own sentence, when the detail does not say it. */
	stripeSays?: string | null;
	/** Stripe had accepted this refund, and the Guest was told of it. */
	guestWasTold?: boolean;
	/** Stripe did not answer: this refund may have left. */
	unanswered?: boolean;
	/** For « C'est rendu »: see `owedOtherwiseEver` in deposit.ts. */
	owedUpTo?: number;
	/**
	 * For « C'est rendu » on a refused refund: see `closeRefusedRefund`. Absent
	 * while a request is without an answer: it is asked again first.
	 */
	refusedUpTo?: number;
	/** The Reservation's Admin page, or Stripe's for a dispute. */
	href: string;
}

export interface MoneyAlertCounts {
	total: number;
	byKind: Partial<Record<MoneyAlertKind, number>>;
}

/**
 * refund_failed: a Payment that records a refund refused by Stripe, left
 * without an answer or given up later (refund-failure.ts), for what is still
 * owed of it, whatever became of the Reservation (`refundFailureOwed`).
 */
async function refundFailedAlerts(only?: string): Promise<MoneyAlert[]> {
	type Row = {
		paymentId: string;
		reservationId: string;
		guestName: string;
		eventTitle: string | null;
		eventTitleEn: string | null;
		seatingStart: Date;
		timeZone: string;
		status: string;
		depositAmount: number;
		amount: number;
		refundedAmount: number;
		currency: string;
		lastError: string | null;
	};
	const rows: Row[] = await db
		.select({
			paymentId: payments.id,
			reservationId: reservations.id,
			guestName: reservations.guestName,
			eventTitle: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			status: reservations.status,
			depositAmount: reservations.depositAmount,
			amount: payments.amount,
			refundedAmount: payments.refundedAmount,
			currency: payments.currency,
			lastError: payments.lastError
		})
		.from(payments)
		.innerJoin(reservations, eq(payments.reservationId, reservations.id))
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(
			and(
				like(payments.lastError, `${REFUND_FAILED}%`),
				lt(payments.refundedAmount, payments.amount),
				inArray(reservations.status, ['cancelled', 'confirmed', 'expired']),
				only ? eq(reservations.id, only) : undefined
			)
		);
	const deposits = await depositsPaid(db, rows.map((row) => row.reservationId));
	const owedOn = (row: Row, failure: RefundFailure) =>
		refundFailureOwed(failure, row, row, deposits.get(row.reservationId)!);
	const closedOn = (row: Row) =>
		deposits.get(row.reservationId)!.refusedClosed.reduce((sum, line) => sum + line.amount, 0);

	return rows
		.map((row) => ({ row, failure: readRefundFailure(row.lastError)! }))
		.filter(({ row, failure }) => owedOn(row, failure) > 0)
		.map(({ row, failure }) => ({ row, failure, said: refundFailureFr(failure) }))
		.map(({ row, failure, said }) => ({
			kind: 'refund_failed' as const,
			reservationId: row.reservationId,
			guestName: shownGuestName(row.guestName),
			// The back office is French (CONTEXT.md); fall back to English.
			eventTitle: row.eventTitle || row.eventTitleEn || 'Sans titre',
			seatingStart: row.seatingStart,
			timeZone: row.timeZone,
			amount: owedOn(row, failure),
			currency: row.currency,
			detail: said.reason,
			stripeSays: said.stripeSays,
			unanswered: said.unanswered,
			guestWasTold: failure.guestWasTold ?? false,
			refusedUpTo: failure.unanswered ? undefined : closedOn(row) + owedOn(row, failure),
			href: `/admin/reservations/${row.reservationId}`
		}))
		.sort((a: MoneyAlert, b: MoneyAlert) => a.seatingStart.getTime() - b.seatingStart.getTime());
}

/**
 * gift_card_lost: a part of a Deposit, or of what was paid at the door before
 * a cancellation, that was to go back on a gift card which can no longer take
 * it (cancelled, expired), as the Journal tells.
 * Nothing in the app gives it back: a person does, by another means, and
 * says so (« C'est rendu »).
 */
async function giftCardLostAlerts(): Promise<MoneyAlert[]> {
	const owed: { reservationId: string | null }[] = await db
		.select({ reservationId: auditLog.entityId })
		.from(auditLog)
		.where(
			and(
				eq(auditLog.entityType, 'reservation'),
				eq(auditLog.action, OWED_OTHERWISE_ACTION),
				sql`${auditLog.metadata}->>'owedOtherwise' is not null`
			)
		)
		.groupBy(auditLog.entityId);
	if (owed.length === 0) return [];
	const ids = owed.flatMap((row) => row.reservationId ?? []);
	type Row = {
		reservationId: string;
		guestName: string;
		eventTitle: string | null;
		eventTitleEn: string | null;
		seatingStart: Date;
		timeZone: string;
		currency: string;
	};
	const rows: Row[] = await db
		.select({
			reservationId: reservations.id,
			guestName: reservations.guestName,
			eventTitle: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			currency: reservations.currency
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(inArray(reservations.id, ids));
	const deposits = await depositsPaid(db, ids);

	return rows
		.filter((row) => deposits.get(row.reservationId)!.owedOtherwise > 0)
		.map((row) => {
			const { owedOtherwise, owedOtherwiseEver, held } = deposits.get(row.reservationId)!;
			return {
				kind: 'gift_card_lost' as const,
				reservationId: row.reservationId,
				guestName: shownGuestName(row.guestName),
				eventTitle: row.eventTitle || row.eventTitleEn || 'Sans titre',
				seatingStart: row.seatingStart,
				timeZone: row.timeZone,
				amount: owedOtherwise,
				currency: row.currency,
				detail: owedOtherwiseFr(held.giftCardRefusal, owedOtherwise, row.currency),
				owedUpTo: owedOtherwiseEver,
				href: `/admin/reservations/${row.reservationId}`
			};
		})
		.sort((a: MoneyAlert, b: MoneyAlert) => a.seatingStart.getTime() - b.seatingStart.getTime());
}

/**
 * paid_without_seat: a succeeded (or partially refunded) Payment on an
 * expired or cancelled Reservation that is not fully refunded. The
 * late-payment path refunds these automatically, so this only appears
 * when that refund failed. The Admin refunds by hand on the
 * Reservation's Admin page.
 *
 * A cancellation is written in the Journal once its refund is over: with
 * that line, what is left of the Deposit was kept on purpose. Without it, the
 * refund never left. Nor is anything asked that someone has closed by hand.
 */
async function paidWithoutSeatAlerts(only?: string): Promise<MoneyAlert[]> {
	type Row = {
		reservationId: string;
		guestName: string;
		eventTitle: string | null;
		eventTitleEn: string | null;
		seatingStart: Date;
		timeZone: string;
		currency: string;
		paidAt: Date | null;
		createdAt: Date;
	};
	const rows: Row[] = await db
		.select({
			reservationId: reservations.id,
			guestName: reservations.guestName,
			eventTitle: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			currency: payments.currency,
			paidAt: payments.webhookProcessedAt,
			createdAt: payments.createdAt
		})
		.from(payments)
		.innerJoin(reservations, eq(payments.reservationId, reservations.id))
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(
			and(
				inArray(payments.status, ['succeeded', 'partially_refunded']),
				inArray(reservations.status, ['expired', 'cancelled']),
				lt(payments.refundedAmount, payments.amount),
				or(
					eq(reservations.status, 'expired'),
					notExists(
						db
							.select({ id: auditLog.id })
							.from(auditLog)
							.where(
								and(
									eq(auditLog.entityType, 'reservation'),
									sql`${auditLog.entityId} = ${reservations.id}::text`,
									eq(auditLog.action, 'reservation.cancel')
								)
							)
					)
				),
				only ? eq(reservations.id, only) : undefined,
				// One with a refused refund is a refund_failed alert: don't
				// list it twice.
				or(isNull(payments.lastError), notLike(payments.lastError, `${REFUND_FAILED}%`))
			)
		);
	const deposits = await depositsPaid(db, rows.map((row) => row.reservationId));

	// A gift card's share that never went back is owed too.
	const owedOn = (reservationId: string) => {
		const { held, refusedClosed } = deposits.get(reservationId)!;
		// Given by another means, it is not held any more; dropped, it still is.
		const dropped = refusedClosed.reduce((sum, line) => (line.otherwise ? sum : sum + line.amount), 0);
		return heldTotal(held) - dropped;
	};

	return rows
		.filter((row) => owedOn(row.reservationId) > 0)
		.map((row) => ({
			kind: 'paid_without_seat' as const,
			reservationId: row.reservationId,
			guestName: shownGuestName(row.guestName),
			eventTitle: row.eventTitle || row.eventTitleEn || 'Sans titre',
			seatingStart: row.seatingStart,
			timeZone: row.timeZone,
			amount: owedOn(row.reservationId),
			currency: row.currency,
			detail: `Payé le ${dateTime(row.paidAt ?? row.createdAt, PARIS)}`,
			href: `/admin/reservations/${row.reservationId}`
		}))
		.sort((a: MoneyAlert, b: MoneyAlert) => a.seatingStart.getTime() - b.seatingStart.getTime());
}

/**
 * What a Reservation is still owed, as À traiter says it: a refund that did
 * not go through, or a payment without a seat. Null when nobody has to give
 * anything back through its Admin page.
 */
export async function refundOwed(reservationId: string): Promise<MoneyAlert | null> {
	const [failed] = await refundFailedAlerts(reservationId);
	return failed ?? (await paidWithoutSeatAlerts(reservationId))[0] ?? null;
}

/**
 * What the app gave back through Stripe on Reservations that it kept on
 * purpose (a refund without cancelling, Guests removed), as the Journal
 * tells. What a gift card received is apart: it is not on the Payment. What
 * Stripe refused for Guests removed counts, once: someone gives it back on
 * purpose, here (a later refund, which has its own line) or in Stripe.
 */
async function givenBackOnPurpose(reservationIds: string[]): Promise<Map<string | null, number>> {
	const lines: { reservationId: string | null; action: string; metadata: unknown }[] = await db
		.select({ reservationId: auditLog.entityId, action: auditLog.action, metadata: auditLog.metadata })
		.from(auditLog)
		.where(
			and(
				eq(auditLog.entityType, 'reservation'),
				inArray(auditLog.entityId, reservationIds),
				inArray(auditLog.action, [
					'reservation.refund',
					'reservation.refund_failed',
					'reservation.change_guests'
				])
			)
		)
		.orderBy(asc(auditLog.createdAt));

	const byReservation = new Map<string | null, { given: number; owed: number }>();
	for (const { reservationId, action, metadata } of lines) {
		const { amount = 0, giftCardAmount = 0, refundAmount = 0, missing = 0 } = (metadata ?? {}) as Record<string, number | undefined>;
		const { given, owed } = byReservation.get(reservationId) ?? { given: 0, owed: 0 };
		const now = amount + refundAmount - giftCardAmount;
		byReservation.set(reservationId, {
			given: given + now,
			owed: action === 'reservation.change_guests' ? owed + missing : Math.max(0, owed - now)
		});
	}
	return new Map([...byReservation].map(([id, { given, owed }]) => [id, given + owed]));
}

/**
 * refunded_but_active: a Payment refunded in full by hand in the Stripe
 * dashboard, at least in part, on a still-confirmed Reservation: its seats
 * stay taken and its Ticket still scans. The Admin cancels the Reservation
 * from its Admin page. When the app itself gave everything back, someone
 * chose to keep the Reservation: nothing is left to do.
 */
async function refundedButActiveAlerts(): Promise<MoneyAlert[]> {
	type Row = {
		reservationId: string;
		guestName: string;
		eventTitle: string | null;
		eventTitleEn: string | null;
		seatingStart: Date;
		timeZone: string;
		refundedAmount: number;
		currency: string;
	};
	const rows: Row[] = await db
		.select({
			reservationId: reservations.id,
			guestName: reservations.guestName,
			eventTitle: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			refundedAmount: payments.refundedAmount,
			currency: payments.currency
		})
		.from(payments)
		.innerJoin(reservations, eq(payments.reservationId, reservations.id))
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(
			and(
				eq(payments.status, 'refunded'),
				eq(reservations.status, 'confirmed')
			)
		);
	if (rows.length === 0) return [];
	const onPurpose = await givenBackOnPurpose(rows.map((row) => row.reservationId));

	return rows
		.filter((row) => row.refundedAmount > (onPurpose.get(row.reservationId) ?? 0))
		.map((row) => ({
			kind: 'refunded_but_active' as const,
			reservationId: row.reservationId,
			guestName: shownGuestName(row.guestName),
			eventTitle: row.eventTitle || row.eventTitleEn || 'Sans titre',
			seatingStart: row.seatingStart,
			timeZone: row.timeZone,
			amount: row.refundedAmount,
			currency: row.currency,
			detail: `Remboursé : ${formatCurrency(row.refundedAmount, row.currency, 'fr-FR')}`,
			href: `/admin/reservations/${row.reservationId}`
		}))
		.sort((a: MoneyAlert, b: MoneyAlert) => a.seatingStart.getTime() - b.seatingStart.getTime());
}

/** Stripe's dispute reasons, in French; unknown ones stay as Stripe says. */
const DISPUTE_REASONS_FR: Record<string, string> = {
	fraudulent: 'fraude',
	duplicate: 'paiement en double',
	product_not_received: 'prestation non reçue',
	product_unacceptable: 'prestation contestée',
	unrecognized: 'paiement non reconnu',
	credit_not_processed: 'remboursement non reçu',
	subscription_canceled: 'abonnement annulé',
	general: 'motif général'
};

/** The dispute's Stripe dashboard URL (with /test in test mode). */
function stripeDisputeUrl(stripeDisputeId: string): string {
	const prefix = env.STRIPE_SECRET_KEY.startsWith('sk_test_') ? '/test' : '';
	return `https://dashboard.stripe.com${prefix}/disputes/${stripeDisputeId}`;
}

/**
 * dispute_open: a Stripe dispute awaiting a response (needs_response,
 * warning_needs_response), soonest evidence deadline first. Disputes under
 * review, won, lost or closed are not alerts.
 */
async function disputeOpenAlerts(): Promise<MoneyAlert[]> {
	type Row = {
		reservationId: string;
		guestName: string;
		eventTitle: string | null;
		eventTitleEn: string | null;
		seatingStart: Date;
		timeZone: string;
		amount: number;
		currency: string;
		reason: string | null;
		evidenceDueBy: Date | null;
		stripeDisputeId: string;
	};
	const rows: Row[] = await db
		.select({
			reservationId: reservations.id,
			guestName: reservations.guestName,
			eventTitle: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			amount: disputes.amount,
			currency: disputes.currency,
			reason: disputes.reason,
			evidenceDueBy: disputes.evidenceDueBy,
			stripeDisputeId: disputes.stripeDisputeId
		})
		.from(disputes)
		.innerJoin(payments, eq(disputes.paymentId, payments.id))
		.innerJoin(reservations, eq(payments.reservationId, reservations.id))
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(inArray(disputes.status, ['needs_response', 'warning_needs_response']))
		.orderBy(asc(disputes.evidenceDueBy));

	return rows.map((row) => {
		const deadline = row.evidenceDueBy
			? ` — réponse attendue avant le ${dateTime(row.evidenceDueBy, PARIS)}`
			: '';
		return {
			kind: 'dispute_open' as const,
			reservationId: row.reservationId,
			guestName: shownGuestName(row.guestName),
			eventTitle: row.eventTitle || row.eventTitleEn || 'Sans titre',
			seatingStart: row.seatingStart,
			timeZone: row.timeZone,
			amount: row.amount,
			currency: row.currency,
			detail: `${row.reason ? (DISPUTE_REASONS_FR[row.reason] ?? row.reason) : 'litige'}${deadline}`,
			href: stripeDisputeUrl(row.stripeDisputeId)
		};
	});
}

/** A Day ends at 6 a.m. the next morning, on the Event's clock. */
const DAY_END_MINUTES = 6 * 60;

/**
 * balance_unsettled: a confirmed, non-Comp Reservation with a Balance
 * still owed, at least one Check-in, and a Seating whose Day is over
 * (it ended at 6 a.m. the next morning, in the Event's Time Zone). Only
 * the last 30 days of Seatings, so old data does not flood the page.
 */
async function balanceUnsettledAlerts(now: Date): Promise<MoneyAlert[]> {
	type Row = {
		reservationId: string;
		guestName: string;
		eventTitle: string | null;
		eventTitleEn: string | null;
		seatingStart: Date;
		status: string;
		isComp: boolean;
		balanceAmount: number;
		balanceSettledAmount: number;
		giftCardPaidAtDoor: number;
		quantity: number;
		currency: string;
		timeZone: string;
		day: string;
	};
	// Broad SQL filter (last 31 days by start time); the exact Day-end and
	// check-in tests follow in TypeScript, where the Time Zone lives.
	const rows: Row[] = await db
		.select({
			reservationId: reservations.id,
			guestName: reservations.guestName,
			eventTitle: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			status: reservations.status,
			isComp: reservations.isComp,
			balanceAmount: reservations.balanceAmount,
			balanceSettledAmount: reservations.balanceSettledAmount,
			giftCardPaidAtDoor,
			quantity: reservations.quantity,
			currency: reservations.currency,
			day: eventDays.date
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(
			and(
				eq(reservations.status, 'confirmed'),
				eq(reservations.isComp, false),
				gt(reservations.balanceAmount, 0),
				gte(eventSessions.startTime, new Date(now.getTime() - 31 * 24 * 3_600_000))
			)
		);
	if (rows.length === 0) return [];

	// Arrived guests: the sum of Check-ins not undone, per Reservation.
	const arrivedRows: { reservationId: string; arrived: number }[] = await db
		.select({
			reservationId: checkIns.reservationId,
			arrived: sql<number>`coalesce(sum(${checkIns.guests}), 0)::int`
		})
		.from(checkIns)
		.where(
			and(
				inArray(
					checkIns.reservationId,
					rows.map((row) => row.reservationId)
				),
				isNull(checkIns.undoneAt)
			)
		)
		.groupBy(checkIns.reservationId);
	const arrivedByReservation = new Map<string, number>(arrivedRows.map((r) => [r.reservationId, r.arrived]));

	return rows
		.map((row) => ({ ...row, due: balanceToCollect(row) ?? 0 }))
		.filter(
			(row) =>
				row.due > 0 &&
				// The Day is over: it ended at 6 a.m. the next morning, Event time.
				wallClockToInstant(row.day, DAY_END_MINUTES + 24 * 60, row.timeZone).getTime() <=
					now.getTime() &&
				(arrivedByReservation.get(row.reservationId) ?? 0) > 0 &&
				// Only the last 30 days (the SQL window is a day wider).
				row.seatingStart.getTime() >= now.getTime() - 30 * 24 * 3_600_000
		)
		.map((row) => ({
			kind: 'balance_unsettled' as const,
			reservationId: row.reservationId,
			guestName: shownGuestName(row.guestName),
			eventTitle: row.eventTitle || row.eventTitleEn || 'Sans titre',
			seatingStart: row.seatingStart,
			timeZone: row.timeZone,
			amount: row.due,
			currency: row.currency,
			detail: `${arrivedByReservation.get(row.reservationId)} / ${row.quantity} arrivés`,
			href: `/admin/reservations/${row.reservationId}`
		}))
		// Grouped by Event, then Seating.
		.sort(
			(a: MoneyAlert, b: MoneyAlert) =>
				a.eventTitle.localeCompare(b.eventTitle) ||
				a.seatingStart.getTime() - b.seatingStart.getTime()
		);
}

/** Every open money alert, in page order. */
export async function moneyAlerts(now = new Date()): Promise<MoneyAlert[]> {
	const alerts: MoneyAlert[] = [
		...(await refundFailedAlerts()),
		...(await giftCardLostAlerts()),
		...(await paidWithoutSeatAlerts()),
		...(await refundedButActiveAlerts()),
		...(await disputeOpenAlerts()),
		...(await balanceUnsettledAlerts(now))
	];
	return alerts;
}

/** How many alerts are open, total and per kind (for the sidebar badge). */
export async function moneyAlertCounts(now = new Date()): Promise<MoneyAlertCounts> {
	const alerts = await moneyAlerts(now);
	const byKind: Partial<Record<MoneyAlertKind, number>> = {};
	for (const alert of alerts) {
		byKind[alert.kind] = (byKind[alert.kind] ?? 0) + 1;
	}
	return { total: alerts.length, byKind };
}

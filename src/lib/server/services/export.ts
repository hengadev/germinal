import { db } from '../db';
import { reservations, payments, eventSessions, events, waitlist, users, subscribers } from '../db/schema';
import { eq, and, desc, sql, inArray, isNull, isNotNull } from 'drizzle-orm';
import { arrivedByReservation } from './check-ins';
import { giftCardPaidAtDoor } from './door-payments';
import { env } from '../env';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import { reservationAmounts, balanceToCollect } from '#lib/utils/balance-due.ts';

/**
 * Format date to ISO-like string
 */
function formatDate(date: Date): string {
	return date.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Convert data to CSV format — the one CSV writer every export goes through.
 */
export function arrayToCSV(data: Record<string, unknown>[], headers: string[]): string {
	const csvRows: string[] = [];

	// Add header row
	csvRows.push(headers.map(h => escapeCSV(h)).join(','));

	// Add data rows
	for (const row of data) {
		const values = headers.map(header => {
			const value = row[header];
			return escapeCSV(formatCellValue(value));
		});
		csvRows.push(values.join(','));
	}

	return csvRows.join('\n');
}

/**
 * Escape a value for CSV
 */
function escapeCSV(value: string): string {
	if (value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r')) {
		return `"${value.replace(/"/g, '""')}"`;
	}
	return value;
}

/**
 * Characters a spreadsheet reads as the start of a formula. A text cell
 * starting with one (e.g. a Guest's Dietary Requirements "=HYPERLINK(…)")
 * would run as a formula when an Admin opens the export.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/**
 * Format a cell value for CSV. Only string values are neutralised (prefixed
 * with a single quote): numbers and dates are formatted here, so amounts
 * such as negative refunds stay numeric.
 */
function formatCellValue(value: unknown): string {
	if (value === null || value === undefined) return '';
	if (value instanceof Date) return formatDate(value);
	if (typeof value === 'boolean') return value ? 'Yes' : 'No';
	if (typeof value === 'number') return value.toString();
	const text = String(value);
	return FORMULA_TRIGGER.test(text) ? `'${text}` : text;
}

/**
 * Export all reservations to CSV
 */
export async function exportReservationsToCSV(options: {
	limit?: number;
	status?: string;
	search?: string;
	/** Only this Seating's (event_sessions.id) Reservations. */
	seatingId?: string;
	startDate?: Date;
	endDate?: Date;
} = {}) {
	const { limit = 1000, status, search, seatingId, startDate, endDate } = options;

	const conditions = [
		status ? eq(reservations.status, status as typeof reservations.status.enumValues[number]) : undefined,
		seatingId ? eq(reservations.eventSessionId, seatingId) : undefined,
	].filter((c) => c !== undefined);

	const reservations_data = await db.query.reservations.findMany({
		where: conditions.length > 0 ? and(...conditions) : undefined,
		with: {
			eventSession: {
				with: {
					event: true,
				},
			},
			payment: true,
		},
		extras: { giftCardPaidAtDoor: giftCardPaidAtDoor.as('gift_card_paid_at_door') },
		orderBy: [desc(reservations.createdAt)],
		limit,
	});

	// Apply search filter (case-insensitive, matches frontend behavior)
	let filtered = reservations_data;
	if (search && search.trim()) {
		const query = search.trim().toLowerCase();
		filtered = reservations_data.filter((r: typeof reservations_data[number]) =>
			r.guestName.toLowerCase().includes(query) ||
			r.guestEmail?.toLowerCase().includes(query) ||
			// Titles are missing on an Event published unfinished (ADR 0008).
			r.eventSession.event.titleEn?.toLowerCase().includes(query) ||
			r.eventSession.event.titleFr?.toLowerCase().includes(query) ||
			seatingTitle(r.eventSession, 'en', { timeZone: r.eventSession.event.timeZone }).toLowerCase().includes(query) ||
			seatingTitle(r.eventSession, 'fr', { timeZone: r.eventSession.event.timeZone }).toLowerCase().includes(query)
		);
	}

	// Arrivals (issue 023): guests already in (undone Check-ins excluded),
	// and who settled each Balance, both fetched in one query each.
	const ids = filtered.map((r: typeof filtered[number]) => r.id);
	const arrived = await arrivedByReservation(ids);
	const settledSet = new Set<string>();
	for (const r of filtered) {
		const id = r.balanceSettledBy as string | null;
		if (id !== null) settledSet.add(id);
	}
	const settledByIds: string[] = [...settledSet];
	const settlerRows: { id: string; name: string }[] = settledByIds.length > 0
		? await db
			.select({ id: users.id, name: sql<string>`first_name || ' ' || last_name` })
			.from(users)
			.where(inArray(users.id, settledByIds))
		: [];
	const settlers = new Map(settlerRows.map((row: { id: string; name: string }) => [row.id, row.name]));
	const now = new Date();

	const csvData = filtered.map((r: typeof filtered[number]) => {
		const amounts = reservationAmounts(r);
		const balanceDue = balanceToCollect(r);
		const guestsArrived = arrived.get(r.id) ?? 0;
		// No-shows only count once the Seating is over, and only for booked
		// parties (confirmed, not a Walk-in or a Comp), as in the Attendance.
		const counts = r.status === 'confirmed' && !r.isComp && r.origin !== 'walk_in';
		const noShows = counts && r.eventSession.endTime < now ? Math.max(r.quantity - guestsArrived, 0) : '';
		return {
			'Reservation ID': r.id,
			'Guest Name': r.guestName,
			'Guest Email': r.guestEmail ?? '',
			'Guest Phone': r.guestPhone || '',
			'Notification Preference': r.notificationPreference,
			'Quantity': r.quantity,
			'Total Amount': r.totalAmount / 100,
			'Deposit Paid': amounts.deposit / 100,
			'Balance': amounts.balance / 100,
			// Blank when cancelled/expired: nothing to collect at the venue.
			'Balance Due': balanceDue === null ? '' : balanceDue / 100,
			'Currency': r.currency,
			'Status': r.status,
			'Is Comp': r.isComp,
			'Event': r.eventSession.event.titleEn,
			'Session': seatingTitle(r.eventSession, 'en', { timeZone: r.eventSession.event.timeZone }),
			'Session Start': r.eventSession.startTime,
			'Session End': r.eventSession.endTime,
			'Payment Status': r.payment?.status || (r.isComp ? 'comp' : ''),
			'Payment Method': r.payment?.stripePaymentMethodId || '',
			// Dietary Requirements (issue 041): Admin export only.
			'Dietary Requirements': r.dietaryRequirements ?? '',
			'Dietary Consent At': r.dietaryConsentAt,
			'Guests Arrived': guestsArrived,
			'No-shows': noShows,
			'Balance Settled': r.balanceSettledAt ? 'yes' : 'no',
			'Balance Settled At': r.balanceSettledAt,
			'Balance Settled By': r.balanceSettledBy ? settlers.get(r.balanceSettledBy) ?? '' : '',
			'Origin': r.isComp ? 'comp' : r.origin === 'walk_in' ? 'walk_in' : 'online',
			'Confirmed At': r.confirmedAt,
			'Created At': r.createdAt,
		};
	});

	const headers = [
		'Reservation ID',
		'Guest Name',
		'Guest Email',
		'Guest Phone',
		'Notification Preference',
		'Quantity',
		'Total Amount',
		'Deposit Paid',
		'Balance',
		'Balance Due',
		'Currency',
		'Status',
		'Is Comp',
		'Event',
		'Session',
		'Session Start',
		'Session End',
		'Payment Status',
		'Payment Method',
		'Dietary Requirements',
		'Dietary Consent At',
		'Guests Arrived',
		'No-shows',
		'Balance Settled',
		'Balance Settled At',
		'Balance Settled By',
		'Origin',
		'Confirmed At',
		'Created At',
	];

	return arrayToCSV(csvData, headers);
}

/**
 * Export all payments to CSV
 */
export async function exportPaymentsToCSV(options: {
	limit?: number;
	status?: string;
	startDate?: Date;
	endDate?: Date;
} = {}) {
	const { limit = 1000, status } = options;

	// A relational query takes its limit as an option: findMany() has no
	// .limit() to chain.
	const payments_data = await db.query.payments.findMany({
		where: status
			? eq(payments.status, status as typeof payments.status.enumValues[number])
			: undefined,
		with: {
			reservation: {
				with: {
					eventSession: {
						with: {
							event: true,
						},
					},
				},
			},
		},
		orderBy: [desc(payments.createdAt)],
		limit,
	});

	const csvData = payments_data.map((p: typeof payments_data[number]) => ({
		'Payment ID': p.id,
		'Reservation ID': p.reservationId,
		'Guest Email': p.reservation.guestEmail ?? '',
		'Guest Name': p.reservation.guestName,
		'Amount': p.amount / 100,
		'Currency': p.currency,
		'Status': p.status,
		'Refunded Amount': p.refundedAmount / 100,
		'Stripe Payment Intent ID': p.stripePaymentIntentId,
		'Stripe Charge ID': p.stripeChargeId || '',
		'Receipt URL': p.receiptUrl || '',
		'Created At': p.createdAt,
		'Webhook Processed At': p.webhookProcessedAt,
	}));

	const headers = [
		'Payment ID',
		'Reservation ID',
		'Guest Email',
		'Guest Name',
		'Amount',
		'Currency',
		'Status',
		'Refunded Amount',
		'Stripe Payment Intent ID',
		'Stripe Charge ID',
		'Receipt URL',
		'Created At',
		'Webhook Processed At',
	];

	return arrayToCSV(csvData, headers);
}

/**
 * Export waitlist to CSV
 */
export async function exportWaitlistToCSV(options: { limit?: number } = {}) {
	const { limit = 1000 } = options;

	const waitlist_data = await db.query.waitlist.findMany({
		with: {
			eventSession: {
				with: {
					event: true,
				},
			},
		},
		orderBy: [desc(waitlist.createdAt)],
		limit,
	});

	const csvData = waitlist_data.map((w: typeof waitlist_data[number]) => ({
		'Entry ID': w.id,
		'Name': w.name,
		'Email': w.email,
		'Phone': w.phone || '',
		'Notification Preference': w.notificationPreference,
		'Quantity': w.quantity,
		'Notified': w.notified,
		'Notified At': w.notifiedAt,
		'Expires At': w.expiresAt,
		'Event': w.eventSession.event.titleEn,
		'Session': seatingTitle(w.eventSession, 'en', { timeZone: w.eventSession.event.timeZone }),
		'Session Start': w.eventSession.startTime,
		'Created At': w.createdAt,
	}));

	const headers = [
		'Entry ID',
		'Name',
		'Email',
		'Phone',
		'Notification Preference',
		'Quantity',
		'Notified',
		'Notified At',
		'Expires At',
		'Event',
		'Session',
		'Session Start',
		'Created At',
	];

	return arrayToCSV(csvData, headers);
}

/**
 * Export analytics summary to CSV
 */
export async function exportAnalyticsToCSV(options: {
	startDate?: Date;
	endDate?: Date;
} = {}) {
	// Get payment statistics
	const payments_data = await db.query.payments.findMany({
		where: options.startDate ? sql`${payments.createdAt} >= ${options.startDate}` : undefined,
	});

	const succeededPayments = payments_data.filter((p: typeof payments_data[number]) => p.status === 'succeeded');
	const totalRevenue = succeededPayments.reduce((sum: number, p: typeof succeededPayments[number]) => sum + p.amount, 0);
	const totalTicketsSold = succeededPayments.reduce((sum: number, p: typeof succeededPayments[number]) => sum + ((p as any).reservation?.quantity || 0), 0);

	// Comp Reservations have no Payment record, so they're counted separately
	// off `reservations.isComp` rather than derived from the payments query above.
	const [compRow] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(reservations)
		.where(
			options.startDate
				? and(eq(reservations.isComp, true), sql`${reservations.createdAt} >= ${options.startDate}`)
				: eq(reservations.isComp, true)
		);
	const compReservationsCount = compRow?.count ?? 0;

	const csvData = [
		{
			'Metric': 'Total Revenue',
			'Value': formatCurrency(totalRevenue),
		},
		{
			'Metric': 'Total Payments',
			'Value': payments_data.length.toString(),
		},
		{
			'Metric': 'Successful Payments',
			'Value': succeededPayments.length.toString(),
		},
		{
			'Metric': 'Failed Payments',
			'Value': payments_data.filter((p: typeof payments_data[number]) => p.status === 'failed').length.toString(),
		},
		{
			'Metric': 'Refunded Payments',
			'Value': payments_data.filter((p: typeof payments_data[number]) => p.status === 'refunded' || p.status === 'partially_refunded').length.toString(),
		},
		{
			'Metric': 'Total Tickets Sold',
			'Value': totalTicketsSold.toString(),
		},
		{
			'Metric': 'Average Order Value',
			'Value': succeededPayments.length > 0 ? formatCurrency(totalRevenue / succeededPayments.length) : '€0.00',
		},
		{
			'Metric': 'Comp Reservations',
			'Value': compReservationsCount.toString(),
		},
		{
			'Metric': 'Export Date',
			'Value': new Date().toISOString(),
		},
	];

	const headers = ['Metric', 'Value'];

	return arrayToCSV(csvData, headers);
}

function formatCurrency(cents: number): string {
	return `€${(cents / 100).toFixed(2)}`;
}

/**
 * Export newsletter subscribers to CSV (issue 052): confirmed, subscribed
 * rows only — never unsubscribed ones. UTF-8 with BOM, like the other
 * exports the Admin downloads.
 */
export async function exportSubscribersToCSV(options: { limit?: number } = {}) {
	const { limit = 5000 } = options;

	const rows = await db
		.select()
		.from(subscribers)
		.where(and(isNotNull(subscribers.confirmedAt), isNull(subscribers.unsubscribedAt)))
		.orderBy(desc(subscribers.createdAt))
		.limit(limit);

	const csvData = rows.map((s: typeof rows[number]) => ({
		'Email': s.email,
		'Name': s.name ?? '',
		'Language': s.locale ?? '',
		'Source': s.source,
		'Consent Date': s.consentAt,
		'Confirmation Date': s.confirmedAt,
		// For the sending tool: every news email links to it (one click).
		'Unsubscribe URL': `${env.PUBLIC_URL}/unsubscribe?token=${s.unsubscribeToken}`,
	}));

	const headers = ['Email', 'Name', 'Language', 'Source', 'Consent Date', 'Confirmation Date', 'Unsubscribe URL'];

	// The BOM so Excel opens the file as UTF-8.
	return '\ufeff' + arrayToCSV(csvData, headers);
}

/**
 * Export the Admin Bilan page's filtered table to CSV (issue 058): one
 * row per Event × currency, in the same order as the page (newest first).
 */
export async function exportBilanToCSV(period: '3m' | '12m' | 'tout') {
	const { getPastEventsBilan } = await import('./attendance');
	const { summarizeEvent } = await import('#lib/utils/bilan.ts');
	const pastEvents = await getPastEventsBilan(period);

	const headers = [
		'Événement',
		'Dernière séance',
		'Réservés',
		'Arrivés',
		'No-shows',
		'Walk-ins',
		'Invitations',
		'Capacité',
		'Taux de remplissage',
		'Taux de no-show',
		'Devise',
		'Acomptes conservés',
		'Remboursements',
		'Soldes encaissés',
	];

	const csvData: Record<string, unknown>[] = [];
	for (const event of pastEvents) {
		const summary = summarizeEvent(event.seatings);
		const currencies = event.money.length > 0 ? event.money : [null];
		for (const money of currencies) {
			csvData.push({
				'Événement': event.titleFr,
				'Dernière séance': event.lastSeatingEnd.toISOString().slice(0, 10),
				'Réservés': summary.booked,
				'Arrivés': summary.arrived,
				'No-shows': summary.noShows,
				'Walk-ins': summary.walkInGuests,
				'Invitations': summary.compGuests,
				'Capacité': summary.capacity ?? '',
				'Taux de remplissage': summary.fillRate === null ? '' : summary.fillRate.toFixed(4),
				'Taux de no-show': summary.noShowRate === null ? '' : summary.noShowRate.toFixed(4),
				'Devise': money?.currency ?? '',
				'Acomptes conservés': money?.depositsKept ?? '',
				'Remboursements': money?.refunds ?? '',
				'Soldes encaissés': money?.balancesCollected ?? '',
			});
		}
	}
	return arrayToCSV(csvData, headers);
}

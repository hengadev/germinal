/**
 * The figures of Analytiques, as the page and its file both say them: one list,
 * so that a figure has one name and one value.
 */

/** An amount in one currency, in cents. Several are listed, never added up. */
export interface CurrencyAmount {
	currency: string;
	amount: number;
}

export type DateRange = '7d' | '30d' | '90d' | 'all';

/** The days each period covers; null for no limit. */
export const RANGE_DAYS: Record<DateRange, number | null> = { '7d': 7, '30d': 30, '90d': 90, all: null };

/** The period of an address, 30 days when it says none that exists. */
export function parseDateRange(value: string | null): DateRange {
	return value !== null && Object.hasOwn(RANGE_DAYS, value) ? (value as DateRange) : '30d';
}

export interface AnalyticsMetrics {
	/** What was paid online, less what was given back. */
	totalRevenue: CurrencyAmount[];
	totalPayments: number;
	/** Those of which something is left, given back in part or not. */
	successfulPayments: number;
	failedPayments: number;
	/** Given back in full. */
	refundedPayments: number;
	/** In percent. */
	successRate: number;
	averageOrderValue: CurrencyAmount[];
	/** Places still held by a payment of which something is left. */
	totalTicketsSold: number;
	compReservations: number;
}

export type AnalyticsFigure = { key: string; label: string; sub: string } & (
	| { money: CurrencyAmount[] }
	/** As both write it. */
	| { text: string }
);

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

export function analyticsFigures(metrics: AnalyticsMetrics): AnalyticsFigure[] {
	const { successfulPayments, refundedPayments, totalTicketsSold } = metrics;
	return [
		{ key: 'revenue', label: 'Revenu Net', sub: 'après remboursements', money: metrics.totalRevenue },
		{ key: 'average', label: 'Panier Moyen', sub: 'par paiement réussi', money: metrics.averageOrderValue },
		{ key: 'tickets', label: 'Billets Vendus', sub: 'confirmés', text: String(totalTicketsSold) },
		{ key: 'success-rate', label: 'Taux de Réussite', sub: 'des paiements', text: `${metrics.successRate.toFixed(1)}%` },
		{ key: 'successful', label: 'Paiements Réussis', sub: `sur ${metrics.totalPayments} total`, text: String(successfulPayments) },
		{ key: 'failed', label: 'Paiements Échoués', sub: 'à relancer si nécessaire', text: String(metrics.failedPayments) },
		{
			key: 'refund-rate',
			label: 'Taux de Remboursement',
			sub: `${refundedPayments} remboursement(s)`,
			text: `${(ratio(refundedPayments, successfulPayments) * 100).toFixed(1)}%`,
		},
		{ key: 'tickets-per-order', label: 'Billets / Commande', sub: 'en moyenne', text: ratio(totalTicketsSold, successfulPayments).toFixed(1) },
		{ key: 'comps', label: 'Invitations', sub: 'billets offerts, hors paiement', text: String(metrics.compReservations) },
	];
}

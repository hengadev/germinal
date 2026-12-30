/**
 * The figures of Analytiques, as the page and its file both say them: one list,
 * so that a figure has one name and one value.
 */

import { DEFAULT_EVENT_CURRENCY, formatCurrency } from './currency.ts';

/** An amount in one currency, in cents. Several are listed, never added up. */
export interface CurrencyAmount {
	currency: string;
	amount: number;
}

/** The sums of `amountOf`, one per currency. */
export function sumByCurrency<T extends { currency: string }>(items: T[], amountOf: (item: T) => number): CurrencyAmount[] {
	const sums = new Map<string, number>();
	for (const item of items) sums.set(item.currency, (sums.get(item.currency) ?? 0) + amountOf(item));
	return [...sums]
		.map(([currency, amount]) => ({ currency, amount }))
		.sort((a, b) => a.currency.localeCompare(b.currency));
}

/** Two currencies side by side, never added up. */
export function formatAmounts(list: CurrencyAmount[]): string {
	const amounts = list.length > 0 ? list : [{ currency: DEFAULT_EVENT_CURRENCY, amount: 0 }];
	return amounts.map(({ amount, currency }) => formatCurrency(amount, currency, 'fr-FR')).join(' · ');
}

/**
 * The parts of a whole in whole percents that add up to 100: each is rounded
 * down, then the points left go to those that lost the most.
 */
export function percentShares(amounts: number[]): number[] {
	const whole = amounts.reduce((total, amount) => total + amount, 0);
	if (whole === 0) return amounts.map(() => 0);
	const exact = amounts.map((amount) => (amount * 100) / whole);
	const shares = exact.map(Math.floor);
	const left = 100 - shares.reduce((total, share) => total + share, 0);
	exact
		.map((value, index) => ({ index, lost: value - shares[index] }))
		.sort((a, b) => b.lost - a.lost || a.index - b.index)
		.slice(0, left)
		.forEach(({ index }) => (shares[index] += 1));
	return shares;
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
	paidOnline: CurrencyAmount[];
	totalPayments: number;
	/** Those of which something is left, given back in part or not. */
	successfulPayments: number;
	failedPayments: number;
	/** Given back in full. */
	refundedPayments: number;
	/** The full price of the confirmed Reservations, Comps left out, divided by their number. */
	averageReservation: CurrencyAmount[];
	/** Places of the confirmed Reservations, Comps left out. */
	placesSold: number;
	/** Places still held by a payment of which something is left. */
	ticketsInOrders: number;
	compReservations: number;
}

export type AnalyticsFigure = {
	key: string;
	/** As the file writes it: a spreadsheet may look for it. */
	label: string;
	/** As the page says it, where that differs. */
	name?: string;
	sub: string;
	href?: string;
} & (
	| { money: CurrencyAmount[] }
	/** As the file writes it, and as the page does where French differs: « 2,7 % ». */
	| { text: string; shown?: string }
);

const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

const oneDecimal = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

export function analyticsFigures(metrics: AnalyticsMetrics): AnalyticsFigure[] {
	const { successfulPayments, refundedPayments } = metrics;
	return [
		{
			key: 'revenue',
			label: 'Payé en ligne',
			sub: 'Les soldes payés sur place sont dans Bilan',
			href: '/admin/bilan',
			money: metrics.paidOnline,
		},
		{ key: 'average', label: 'Réservation moyenne', sub: 'prix complet, réservations confirmées', money: metrics.averageReservation },
		{ key: 'places', label: 'Places vendues', sub: 'réservations confirmées', text: String(metrics.placesSold) },
		{ key: 'successful', label: 'Paiements Réussis', name: 'Paiements réussis', sub: `sur ${metrics.totalPayments} total`, text: String(successfulPayments) },
		{ key: 'failed', label: 'Paiements Échoués', name: 'Paiements échoués', sub: 'à relancer si nécessaire', text: String(metrics.failedPayments) },
		{
			key: 'refund-rate',
			label: 'Taux de Remboursement',
			name: 'Taux de remboursement',
			sub: `${refundedPayments} remboursement(s)`,
			text: `${(ratio(refundedPayments, successfulPayments + refundedPayments) * 100).toFixed(1)}%`,
			shown: ratio(refundedPayments, successfulPayments + refundedPayments).toLocaleString('fr-FR', {
				style: 'percent',
				...oneDecimal,
			}),
		},
		{
			key: 'tickets-per-order',
			label: 'Billets / Commande',
			name: 'Personnes par réservation',
			sub: 'en moyenne',
			text: ratio(metrics.ticketsInOrders, successfulPayments).toFixed(1),
			shown: ratio(metrics.ticketsInOrders, successfulPayments).toLocaleString('fr-FR', oneDecimal),
		},
		{ key: 'comps', label: 'Invitations', sub: 'offertes, hors paiement', text: String(metrics.compReservations) },
	];
}

/**
 * What the end of a Reservation's line says in the list of the admin, under its amount: one
 * thing, the one that asks for something first.
 */
import { balanceToCollect, type BalanceSource } from './balance-due.ts';
import { formatCurrency } from './currency.ts';
import { paymentBadge, reservationBadge } from './status-looks.ts';

export interface LineSource extends BalanceSource {
	currency: string;
	paymentStatus: string;
	balanceSettledAt?: string | Date | null;
}

export interface LineState {
	text: string;
	/** In ink when someone has something to do or to know, in red when it went wrong, quiet when all is in order or closed. */
	tone: 'ink' | 'act' | 'quiet';
}

/** A payment that is not simply made: said before what is left to collect. */
const UNSETTLED = new Set(['pending', 'processing', 'failed', 'refunded', 'partially_refunded']);

export function lineState(r: LineSource): LineState {
	if (r.status === 'pending') return { text: reservationBadge(r.status).text, tone: 'ink' };
	if (r.status !== 'confirmed') return { text: reservationBadge(r.status).text, tone: 'quiet' };
	if (r.isComp) return { text: 'Invitation', tone: 'quiet' };
	const payment = paymentBadge(r.paymentStatus, r.status);
	if (UNSETTLED.has(r.paymentStatus)) return { text: payment.text, tone: payment.look === 'act' ? 'act' : 'ink' };
	const balance = balanceToCollect(r) ?? 0;
	if (balance > 0) return { text: `Reste ${formatCurrency(balance, r.currency, 'fr-FR')}`, tone: 'ink' };
	if (r.balanceSettledAt) return { text: 'Solde réglé', tone: 'quiet' };
	return { text: payment.text, tone: 'quiet' };
}

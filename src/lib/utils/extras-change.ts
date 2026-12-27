/**
 * A change of the Extras of a Reservation, priced the same way for what the
 * Admin reads before the click and for what the server then writes.
 */
import { reviseBalance, type BalanceRevision, type PaidOnSite } from './balance-due.ts';

/** Upper bound on an Extra's quantity, unless the party is larger. */
export const MAX_EXTRA_QUANTITY = 20;

/** The most an Extra can be raised to on a party of this size. */
export const maxExtraQuantity = (partySize: number): number => Math.max(MAX_EXTRA_QUANTITY, partySize);

export interface ExtraLine {
	unitPrice: number;
	quantity: number;
}

export interface ExtrasQuote {
	total: number;
	deposit: number;
	balance: number;
	onSite: BalanceRevision;
}

const sumOf = (lines: ExtraLine[]) => lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

/** The new figures once the Extras `before` become those `after`. */
export function quoteExtrasChange(
	party: PaidOnSite & { totalAmount: number; depositAmount: number; isComp: boolean },
	before: ExtraLine[],
	after: ExtraLine[]
): ExtrasQuote {
	// A Comp stays free, whatever is added to it.
	const total = party.isComp ? 0 : party.totalAmount - sumOf(before) + sumOf(after);
	// The Deposit paid online never changes, unless the new total falls under it.
	const deposit = Math.min(party.depositAmount, total);
	const balance = total - deposit;
	return { total, deposit, balance, onSite: reviseBalance(party, balance) };
}

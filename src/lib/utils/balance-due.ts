/**
 * Balance due on admin reservation lists and detail (issue 024).
 *
 * A Reservation stores how its total (after discount) splits between the
 * Deposit paid online and the Balance due at the venue
 * (`deposit_amount + balance_amount = total_amount`, issue 023). These
 * helpers turn that into what the admin back-office shows, so whoever runs
 * the door knows how much to collect from each Guest.
 *
 * Pure, so both the server loads and the Svelte pages use the same rules.
 */
import { formatCurrency } from './currency.ts';
import { fuzzyFilter, type Searchable } from './fuzzy-search.ts';

/** Statuses for which the booking no longer stands: nothing to collect. */
const DEAD_STATUSES = new Set(['cancelled', 'expired']);

export interface ReservationAmountsSource {
	status: string;
	totalAmount: number;
	isComp?: boolean | null;
	/** Absent on mock rows / rows predating issue 023. */
	depositAmount?: number | null;
	balanceAmount?: number | null;
}

export interface ReservationAmounts {
	total: number;
	deposit: number;
	balance: number;
}

/**
 * The stored total / Deposit / Balance of a Reservation. Comp Reservations
 * are always 0/0/0. Rows without a stored split (mock data) are treated as
 * paid in full online — the default Deposit rule (100 %) — so the Balance
 * is 0 rather than an invented amount.
 */
export function reservationAmounts(r: ReservationAmountsSource): ReservationAmounts {
	if (r.isComp) return { total: 0, deposit: 0, balance: 0 };
	if (r.depositAmount == null || r.balanceAmount == null) {
		return { total: r.totalAmount, deposit: r.totalAmount, balance: 0 };
	}
	return { total: r.totalAmount, deposit: r.depositAmount, balance: r.balanceAmount };
}

/** What was already paid at the venue toward a Balance, in minor units. The
 * keys are required, so that a caller that forgot to load them is told. */
export interface PaidOnSite {
	/** Collected on the terminal so far (balance_settled_amount). */
	balanceSettledAmount: number | null | undefined;
	/** Net of the ledger's 'door' lines: used at the door, not credited back. */
	giftCardPaidAtDoor: number | null | undefined;
}

export interface BalanceSource extends PaidOnSite {
	status: string;
	isComp?: boolean | null;
	balanceAmount?: number | null;
}

/** What the Guest already paid at the venue, whatever the means. */
export function paidOnSite(r: PaidOnSite): number {
	return (r.balanceSettledAmount ?? 0) + (r.giftCardPaidAtDoor ?? 0);
}

/**
 * What a Guest still owes at the venue: the Balance, minus what gift cards
 * paid at the door, minus what was collected on the terminal, never below 0.
 * Every screen, message, file and alert reads it here, so that two people
 * looking at the same party read the same amount.
 *
 * `null` ("—") when the booking no longer stands (cancelled — including
 * every refunded one — or expired). The stored balance of a cancelled
 * Reservation is kept for the record but must never reach the door as money
 * to collect.
 */
export function balanceToCollect(r: BalanceSource): number | null {
	if (DEAD_STATUSES.has(r.status)) return null;
	if (r.isComp) return 0;
	return Math.max(0, (r.balanceAmount ?? 0) - paidOnSite(r));
}

/** What a new Balance means for a Guest who may already have paid on site. */
export interface BalanceRevision {
	/** Paid at the venue before the change. */
	alreadyPaid: number;
	/** Still owed after it. */
	toCollect: number;
	/** Given back on the gift cards that paid at the door. */
	giftCardCredit: number;
	/** Given back by hand, on the terminal. */
	toGiveBack: number;
	/** balance_settled_amount once this is given back. */
	balanceSettledAmount: number;
}

/**
 * Compare a new Balance with what was already paid at the venue: either a
 * difference is owed, or one has to be given back — first on the gift card
 * that paid at the door, the rest on the terminal.
 */
export function reviseBalance(paid: PaidOnSite, newBalance: number): BalanceRevision {
	const alreadyPaid = paidOnSite(paid);
	const excess = Math.max(0, alreadyPaid - newBalance);
	const giftCardCredit = Math.min(paid.giftCardPaidAtDoor ?? 0, excess);
	const toGiveBack = excess - giftCardCredit;
	return {
		alreadyPaid,
		toCollect: balanceToCollect({ ...paid, status: 'confirmed', balanceAmount: newBalance }) ?? 0,
		giftCardCredit,
		toGiveBack,
		balanceSettledAmount: (paid.balanceSettledAmount ?? 0) - toGiveBack,
	};
}

/**
 * A revision line by line, for the sheet, before confirming: what it is, and
 * how much. Two lines as soon as something was paid, three only when the gift
 * card and the terminal both give back.
 */
export function balanceRevisionLinesFr(revision: BalanceRevision): [label: string, cents: number][] {
	if (revision.alreadyPaid === 0) return [['Reste à régler sur place', revision.toCollect]];
	const lines: [string, number][] = [['Déjà réglé sur place', revision.alreadyPaid]];
	if (revision.giftCardCredit > 0) lines.push(['À recréditer sur la carte cadeau', revision.giftCardCredit]);
	if (revision.toGiveBack > 0) lines.push(['À rendre sur place', revision.toGiveBack]);
	if (lines.length === 1) lines.push(['À encaisser en plus', revision.toCollect]);
	return lines;
}

/** The same in one sentence, for the message once it is done. */
export function describeBalanceRevisionFr(revision: BalanceRevision, currency: string): string {
	const money = (cents: number) => formatCurrency(cents, currency, 'fr-FR');
	if (revision.alreadyPaid === 0) return `Reste à régler sur place : ${money(revision.toCollect)}`;
	const parts = [`Déjà réglé : ${money(revision.alreadyPaid)}`];
	if (revision.toCollect > 0) parts.push(`À encaisser en plus : ${money(revision.toCollect)}`);
	if (revision.giftCardCredit > 0) {
		parts.push(`${money(revision.giftCardCredit)} recrédités sur la carte cadeau`);
	}
	if (revision.toGiveBack > 0) parts.push(`À rendre sur place : ${money(revision.toGiveBack)}`);
	if (parts.length === 1) parts.push('Rien à régler sur place');
	return parts.join(' · ');
}

/**
 * What the door will collect across a set of Reservations: the sum of what
 * is still due on confirmed Reservations only. Pending/processing bookings have
 * not paid their Deposit yet and may still expire, so they are left out.
 */
export function totalBalanceToCollect(rows: BalanceSource[]): number {
	return rows.reduce(
		(sum, r) => (r.status === 'confirmed' ? sum + (balanceToCollect(r) ?? 0) : sum),
		0
	);
}

export interface SearchableReservation {
	/** Its first eight characters are the number on the Ticket. */
	id?: string;
	guestName: string;
	guestEmail: string | null;
	guestPhone?: string | null;
	eventTitle?: string;
	sessionTitle: string;
	/** Other names the search finds it by: the English ones. */
	searchAlso?: (string | null | undefined)[];
}

/** What a Reservation is found by, on the lists and in the file exported from them. */
export function reservationSearchable(r: SearchableReservation): Searchable {
	return {
		text: [r.guestName, r.guestEmail, r.eventTitle, r.sessionTitle, ...(r.searchAlso ?? [])],
		phones: [r.guestPhone],
		codes: [r.id]
	};
}

export interface FilterableReservation extends SearchableReservation {
	status: string;
	seatingId: string;
	sessionTitle: string;
	sessionStartTime: string;
}

export interface ReservationFilters {
	/** `'all'` or a reservation status. */
	status?: string;
	/** `'all'` or a Seating (event_sessions) id. */
	seatingId?: string;
	search?: string;
}

/** Filter admin reservation rows by status, Seating and search; with a search, the closest first. */
export function filterReservations<T extends FilterableReservation>(
	rows: T[],
	filters: ReservationFilters
): T[] {
	const status = filters.status && filters.status !== 'all' ? filters.status : null;
	const seatingId = filters.seatingId && filters.seatingId !== 'all' ? filters.seatingId : null;

	const kept = rows.filter((r) => (!status || r.status === status) && (!seatingId || r.seatingId === seatingId));
	return fuzzyFilter(kept, filters.search ?? '', reservationSearchable);
}

export interface SeatingFilterOption {
	id: string;
	label: string;
}

/**
 * The Seatings present in a set of reservation rows, one option each, in
 * chronological order. When `withEvent` is set (the global list spans
 * several Events) the label is prefixed with the Event title.
 */
export function seatingFilterOptions(
	rows: FilterableReservation[],
	options: { withEvent?: boolean } = {}
): SeatingFilterOption[] {
	const seen = new Map<string, { label: string; start: string }>();
	for (const r of rows) {
		if (seen.has(r.seatingId)) continue;
		const label =
			options.withEvent && r.eventTitle ? `${r.eventTitle} — ${r.sessionTitle}` : r.sessionTitle;
		seen.set(r.seatingId, { label, start: r.sessionStartTime });
	}
	return [...seen.entries()]
		.sort(([, a], [, b]) => a.start.localeCompare(b.start) || a.label.localeCompare(b.label))
		.map(([id, { label }]) => ({ id, label }));
}

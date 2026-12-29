/**
 * Bilan across Events (issue 058): pure rates and averages computed from
 * per-Seating rows, so the Admin page, the CSV export and the tests all
 * agree. Rates are ratios (0–1), null when they cannot be computed.
 *
 * An Event without a single arrival did not use the check-in, or nobody booked
 * it: nobody can tell who came, so it is left out of the rates, of their totals
 * and of the averages.
 */

/** One Seating's figures, as summed by the attendance service. */
export interface BilanSeatingRow {
	eventId: string;
	/** The Day's calendar date, 'YYYY-MM-DD'. */
	date: string;
	kind: 'lunch' | 'dinner';
	booked: number;
	arrived: number;
	noShows: number;
	walkInGuests: number;
	compGuests: number;
	totalCapacity: number | null;
}

/** An Event's figures: the sums over its Seatings, with the two rates. */
export interface EventBilanSummary {
	booked: number;
	arrived: number;
	noShows: number;
	walkInGuests: number;
	compGuests: number;
	/** Sum of the Seatings' capacities; null when none has one. */
	capacity: number | null;
	/** Somebody was let in at this Event, at any of its Seatings. */
	checkInUsed: boolean;
	/** Arrived at the Seatings that have a capacity. */
	arrivedWithCapacity: number;
	/** Arrived ÷ capacity, over the Seatings that have a capacity only;
	 * null when none has one. */
	fillRate: number | null;
	/** No-shows ÷ booked, weighted by guests; null without bookings. */
	noShowRate: number | null;
}

/** An Event's money in one currency, in cents (see the event-money service). */
export interface CurrencyMoney {
	currency: string;
	/** Paid online, less what was given back. */
	depositsKept: number;
	/** What was given back: already out of `depositsKept`. */
	refunds: number;
	/** Paid on site, on the terminal and with gift cards. */
	balancesCollected: number;
}

/** What an Event brought in. The refunds are out of the Deposits kept: never take them off again. */
export function netMoney(money: Pick<CurrencyMoney, 'depositsKept' | 'balancesCollected'>): number {
	return money.depositsKept + money.balancesCollected;
}

/** Sum an Event's per-Seating rows and derive its two rates. */
export function summarizeEvent(rows: BilanSeatingRow[]): EventBilanSummary {
	let booked = 0;
	let arrived = 0;
	let noShows = 0;
	let walkInGuests = 0;
	let compGuests = 0;
	let capacity: number | null = null;
	// A Seating without capacity can't fill: its guests stay out of the rate.
	let arrivedWithCapacity = 0;
	for (const row of rows) {
		booked += row.booked;
		arrived += row.arrived;
		noShows += row.noShows;
		walkInGuests += row.walkInGuests;
		compGuests += row.compGuests;
		if (row.totalCapacity !== null) {
			capacity = (capacity ?? 0) + row.totalCapacity;
			arrivedWithCapacity += row.arrived;
		}
	}
	const checkInUsed = arrived > 0;
	return {
		booked,
		arrived,
		noShows,
		walkInGuests,
		compGuests,
		capacity,
		checkInUsed,
		arrivedWithCapacity,
		fillRate: checkInUsed && capacity !== null && capacity > 0 ? arrivedWithCapacity / capacity : null,
		noShowRate: checkInUsed && booked > 0 ? noShows / booked : null
	};
}

/** The totals row of Bilan, with the number of Events each rate is over. */
export interface BilanTotals {
	booked: number;
	arrived: number;
	/** Of the Events that used the check-in; null when none did. */
	noShows: number | null;
	walkInGuests: number;
	compGuests: number;
	capacity: number | null;
	fillRate: number | null;
	fillRateEvents: number;
	noShowRate: number | null;
	noShowRateEvents: number;
}

/** The counts of all the Events, and each rate over those for which it means something. */
export function totalOfEvents(summaries: EventBilanSummary[]): BilanTotals {
	const sum = (list: EventBilanSummary[], of: (s: EventBilanSummary) => number) =>
		list.reduce((total, summary) => total + of(summary), 0);
	const used = summaries.filter((s) => s.checkInUsed);
	const filled = used.filter((s) => s.fillRate !== null);
	const booked = used.filter((s) => s.noShowRate !== null);
	return {
		booked: sum(summaries, (s) => s.booked),
		arrived: sum(summaries, (s) => s.arrived),
		noShows: used.length > 0 ? sum(used, (s) => s.noShows) : null,
		walkInGuests: sum(summaries, (s) => s.walkInGuests),
		compGuests: sum(summaries, (s) => s.compGuests),
		capacity: summaries.some((s) => s.capacity !== null) ? sum(summaries, (s) => s.capacity ?? 0) : null,
		fillRate: filled.length > 0 ? sum(filled, (s) => s.arrivedWithCapacity) / sum(filled, (s) => s.capacity ?? 0) : null,
		fillRateEvents: filled.length,
		noShowRate: booked.length > 0 ? sum(booked, (s) => s.noShows) / sum(booked, (s) => s.booked) : null,
		noShowRateEvents: booked.length
	};
}

/**
 * The weekday of a Day's 'YYYY-MM-DD' date, without any time-zone shift
 * (the date is a calendar date, not an instant): 0 = Sunday … 6 = Saturday.
 */
export function weekdayFromDayDate(date: string): number {
	const [y, m, d] = date.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** One cell of the averages block: a Service kind × weekday. */
export interface AveragesCell {
	kind: 'lunch' | 'dinner';
	weekday: number;
	seatings: number;
	/** No-shows ÷ booked across the cell's Seatings; null without bookings. */
	noShowRate: number | null;
	/** Walk-in guests ÷ Seatings; null without Seatings. */
	walkInsPerSeating: number | null;
}

/** A cell is left blank until it holds at least this many Seatings. */
export const MIN_SEATINGS_FOR_AVERAGE = 3;

/**
 * No-show rate and Walk-ins per Service kind × weekday over the given
 * Seatings, weighted by guests. Cells with fewer than three Seatings keep
 * their count but their values stay null (rendered blank). The Events without
 * an arrival are left out, whole: not one meal of theirs.
 */
export function computeAverages(rows: BilanSeatingRow[]): AveragesCell[] {
	const groups = new Map<string, { kind: 'lunch' | 'dinner'; weekday: number; seatings: number; booked: number; noShows: number; walkInGuests: number }>();
	const used = new Set(rows.filter((row) => row.arrived > 0).map((row) => row.eventId));
	for (const row of rows.filter((row) => used.has(row.eventId))) {
		const weekday = weekdayFromDayDate(row.date);
		const key = `${row.kind}:${weekday}`;
		let g = groups.get(key);
		if (!g) {
			g = { kind: row.kind, weekday, seatings: 0, booked: 0, noShows: 0, walkInGuests: 0 };
			groups.set(key, g);
		}
		g.seatings += 1;
		g.booked += row.booked;
		g.noShows += row.noShows;
		g.walkInGuests += row.walkInGuests;
	}
	return [...groups.values()]
		.map((g) => ({
			kind: g.kind,
			weekday: g.weekday,
			seatings: g.seatings,
			noShowRate: g.booked > 0 ? g.noShows / g.booked : null,
			walkInsPerSeating: g.seatings > 0 ? g.walkInGuests / g.seatings : null
		}))
		.sort((a, b) => (a.kind === b.kind ? a.weekday - b.weekday : a.kind === 'lunch' ? -1 : 1))
		.map((cell) =>
			cell.seatings >= MIN_SEATINGS_FOR_AVERAGE
				? cell
				: { ...cell, noShowRate: null, walkInsPerSeating: null }
		);
}

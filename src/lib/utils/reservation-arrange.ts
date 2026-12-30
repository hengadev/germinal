/**
 * Which Reservations the list of the admin holds, and in which order: the page and its
 * file both ask here, so that they always name the same people.
 */
import { fuzzyFilter } from './fuzzy-search.ts';
import { reservationSearchable, totalBalanceToCollect, type BalanceSource, type SearchableReservation } from './balance-due.ts';
import { dayOf } from './event-time.ts';
import { capital, formatDay, hourOf, PARIS, plain, shortDay } from './french-dates.ts';
import { nameOf } from './person-name.ts';
import { oneOf } from './one-of.ts';

export const RESERVATIONS_PER_PAGE = 25;
export const RESERVATION_STATUSES = ['confirmed', 'pending', 'cancelled', 'expired'] as const;
/** « Trier par »: the next meals first (the default), or the latest bookings first. */
export const RESERVATION_SORTS = ['booked'] as const;

/** The few columns read for every Reservation: what it is found, ordered and counted by. */
export interface ArrangedReservation extends SearchableReservation, BalanceSource {
	id: string;
	guestFirstName?: string | null;
	guestLastName?: string | null;
	currency: string;
	createdAt: Date;
	seatingId: string;
	/** The Seating's own title, or '' when it has none. */
	seatingTitle: string;
	startTime: Date;
	endTime: Date;
	timeZone: string;
}

export interface ReservationQuery {
	search?: string | null;
	status?: string | null;
	seating?: string | null;
	sort?: string | null;
}

/** « mar. 29 déc. · 19 h 00 », on the Event's clock; the year where it is not this one. */
export function mealTime(start: Date, timeZone: string, now = new Date()): string {
	const day = dayOf(start, timeZone);
	const thisYear = day.slice(0, 4) === dayOf(now, timeZone).slice(0, 4);
	const date = formatDay(day, { weekday: 'short', day: 'numeric', month: 'short', ...(!thisYear && { year: 'numeric' }) });
	return `${date} · ${hourOf(start, timeZone)}`;
}

/** « Réservée le 22 déc. » says the Paris day the booking was made. */
export function bookedDay(createdAt: Date, now = new Date()): string {
	const day = dayOf(createdAt, PARIS);
	return shortDay(day, day.slice(0, 4) !== dayOf(now, PARIS).slice(0, 4));
}

export interface SeatingOption {
	id: string;
	/** « Table d’hiver · mar. 29 déc. · 19 h 00 ». */
	label: string;
}

/** The Seatings booked: those to come, the closest first, then « Passées », the latest first. */
export function seatingChoices(rows: ArrangedReservation[], now = new Date()) {
	const seatings = [...new Map(rows.map((row) => [row.seatingId, row])).values()];
	const labelled = seatings.map((row) => ({
		row,
		label: plain([row.eventTitle, mealTime(row.startTime, row.timeZone, now)].filter(Boolean).join(' · '))
	}));
	// Two Seatings of an Event at the same hour are told apart by their own titles.
	const count = new Map<string, number>();
	for (const { label } of labelled) count.set(label, (count.get(label) ?? 0) + 1);
	const options = labelled.map(({ row, label }) => ({
		row,
		option: { id: row.seatingId, label: count.get(label)! > 1 && row.seatingTitle ? `${label} · ${row.seatingTitle}` : label }
	}));
	const inOrder = (upcoming: boolean) =>
		options
			.filter(({ row }) => row.endTime > now === upcoming)
			.sort((a, b) => (upcoming ? 1 : -1) * (a.row.startTime.getTime() - b.row.startTime.getTime()) || a.option.label.localeCompare(b.option.label, 'fr') || a.option.id.localeCompare(b.option.id))
			.map(({ option }) => option);
	return { upcoming: inOrder(true), past: inOrder(false) };
}

const names = new Intl.Collator('fr', { sensitivity: 'base' });

/**
 * « Prochains repas »: the meals that are not over, the closest first, then the past ones,
 * the latest first; within a meal, by last name. The id ends every tie, so that no row is
 * seen on two pages and none on neither.
 */
function byMeal(rows: ArrangedReservation[], now: Date): ArrangedReservation[] {
	return rows
		.map((row) => {
			const { firstName, lastName } = nameOf({ firstName: row.guestFirstName, lastName: row.guestLastName, fullName: row.guestName });
			return { row, firstName, lastName: lastName || firstName, upcoming: row.endTime > now };
		})
		.sort(
			(a, b) =>
				Number(b.upcoming) - Number(a.upcoming) ||
				(a.upcoming ? 1 : -1) * (a.row.startTime.getTime() - b.row.startTime.getTime()) ||
				a.row.seatingId.localeCompare(b.row.seatingId) ||
				names.compare(a.lastName, b.lastName) ||
				names.compare(a.firstName, b.firstName) ||
				a.row.id.localeCompare(b.row.id)
		)
		.map(({ row }) => row);
}

const byBooking = (rows: ArrangedReservation[]) =>
	[...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));

/**
 * The Reservations that match, in the order of the list; with a search, the closest first.
 * What is none of the choices of a menu is not a filter: the address is written by hand too.
 */
export function arrangeReservations(rows: ArrangedReservation[], query: ReservationQuery, now = new Date()) {
	const seatings = seatingChoices(rows, now);
	const status = oneOf(query.status ?? null, RESERVATION_STATUSES);
	const seating = oneOf(query.seating ?? null, [...seatings.upcoming, ...seatings.past].map((option) => option.id));
	const sort = oneOf(query.sort ?? null, RESERVATION_SORTS);
	const search = query.search?.trim() ?? '';

	const kept = rows.filter((row) => (!status || row.status === status) && (!seating || row.seatingId === seating));
	const matched = fuzzyFilter(sort === 'booked' ? byBooking(kept) : byMeal(kept, now), search, reservationSearchable);

	return {
		matched,
		total: rows.length,
		seatings,
		filters: { search, status, seating, sort },
		/** What the door collects for the chosen Seating, on all that matches. */
		balance: seating && matched.length > 0 ? { amount: totalBalanceToCollect(matched), currency: matched[0].currency } : null
	};
}

export interface DayGroup {
	/** « Mer. 30 décembre », or « Réservées le 30 décembre ». */
	label: string;
	/** How many of all that matches, on every page. */
	count: number;
}

/**
 * The days the list stands under: the day of the meal, on the Event's clock, or the day of the
 * booking with « Dernières réservations ». A meal that is over is apart from one to come the
 * same day, as in the order of the list. With a search there are none: the closest come
 * first, whatever their day.
 */
export function dayGroups(matched: ArrangedReservation[], filters: { search: string; sort: string | null }, now = new Date()) {
	if (filters.search) return null;
	const booked = filters.sort === 'booked';
	const dayOfRow = (row: ArrangedReservation) => (booked ? dayOf(row.createdAt, PARIS) : dayOf(row.startTime, row.timeZone));
	const keyOf = (row: ArrangedReservation) => (booked ? dayOfRow(row) : `${row.endTime > now ? 'next' : 'past'} ${dayOfRow(row)}`);
	const label = (row: ArrangedReservation) => {
		const day = dayOfRow(row);
		const year = day.slice(0, 4) !== dayOf(now, booked ? PARIS : row.timeZone).slice(0, 4) && { year: 'numeric' as const };
		return booked
			? `Réservées le ${formatDay(day, { day: 'numeric', month: 'long', ...year })}`
			: capital(formatDay(day, { weekday: 'short', day: 'numeric', month: 'long', ...year }));
	};
	const groups: Record<string, DayGroup> = {};
	for (const row of matched) {
		const group = (groups[keyOf(row)] ??= { label: label(row), count: 0 });
		group.count += 1;
	}
	return { keyOf, groups };
}

/** The page asked for, or the closest one there is. */
export function pageOf<T>(rows: T[], asked: number, size = RESERVATIONS_PER_PAGE) {
	const pageCount = Math.max(1, Math.ceil(rows.length / size));
	const page = Math.min(Math.max(1, Math.trunc(asked) || 1), pageCount);
	return { page, pageCount, rows: rows.slice((page - 1) * size, page * size) };
}

/**
 * Guest summaries (issue 049): the Admin's « Clients » page. A Guest is
 * their email, lower-cased and trimmed; nothing is stored — every figure
 * is computed from Reservations, Check-ins and payments on demand.
 *
 * Reservations without an email (Walk-ins, on-the-spot Comps) and
 * anonymised ones (ANONYMISED_EMAIL, see jobs/purge-personal-data) are
 * excluded. Visits, arrivals and No-shows only count Seatings that are
 * over; upcoming Reservations are counted apart.
 *
 * A visit is a confirmed Reservation of which at least one Guest was checked
 * in. A No-show is a Guest who was not, as in Bilan: a party of 4 with 3 in is
 * a visit and 1 No-show. When nobody used the check-in for the whole Event,
 * nobody can tell: its confirmed Reservations are visits, without a No-show.
 *
 * What was paid is the rule of event-money: online less what was given back,
 * and on site. It is kept per currency, never summed across currencies.
 */
import { and, eq, sql, inArray } from 'drizzle-orm';
import { sumByCurrency } from '#lib/utils/analytics.ts';
import { db } from '../db';
import { eventSessions, events, reservations, subscribers } from '../db/schema';
import { ANONYMISED_EMAIL } from '../jobs/purge-personal-data';
import { fuzzyFilter } from '#lib/utils/fuzzy-search.ts';
import { emailFromGuestKey, guestKeyFromEmail } from '#lib/utils/guest-email.ts';
import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { paidByReservation } from './event-money';
import { getGuestNotes, tagsByEmail, type GuestNotesRecord } from './guest-notes';

/** The Guest's identity: the normalised email. */
const emailExpr = sql<string>`lower(btrim(${reservations.guestEmail}))`;

/** Guests in, from non-undone Check-ins (as in the attendance service). */
const arrivedExpr = sql<number>`coalesce((
	select sum(ci.guests) from check_ins ci
	where ci.reservation_id = ${reservations.id} and ci.undone_at is null
), 0)::int`;

/** The Seating is over: the door is closed and the counts won't move. */
const overExpr = sql<boolean>`${eventSessions.endTime} <= now()`;

/** A booked Reservation: confirmed, not a Comp, not a Walk-in. */
const bookedExpr = sql`${reservations.status} = 'confirmed' and not ${reservations.isComp} and ${reservations.origin} <> 'walk_in'`;

/** At this Event somebody was let in: it used the check-in, for all its Seatings. */
const checkInUsedExpr = sql<boolean>`${eventSessions.eventId} in (
	select s.event_id from check_ins ci
	join reservations r on r.id = ci.reservation_id
	join event_sessions s on s.id = r.event_session_id
	where ci.undone_at is null and r.status = 'confirmed'
)`;

const visitExpr = sql`${reservations.status} = 'confirmed' and ${overExpr} and (${arrivedExpr} > 0 or not ${checkInUsedExpr})`;

/** Booked for a Seating that is over, at an Event that used the check-in: who is missing did not come. */
const countsNoShowsExpr = sql`${bookedExpr} and ${overExpr} and ${checkInUsedExpr}`;

const isGuestEmailExpr = sql`${emailExpr} <> '' and ${emailExpr} <> ${ANONYMISED_EMAIL}`;

export type GuestSort = 'last-visit' | 'visits' | 'amount';

export interface GuestAmount {
	currency: string;
	amount: number;
}

export interface GuestRow {
	email: string;
	name: string;
	visits: number;
	guestsArrived: number;
	noShows: number;
	/** Paid per currency. */
	amounts: GuestAmount[];
	lastVisit: string | null;
	/** The clock of the Event of that visit, which its Day is read on. */
	lastVisitTimeZone: string;
	/** Confirmed Reservations whose Seating is not over. */
	upcoming: number;
	/** Tags from the Guest's notes-and-tags row (issue 050). */
	tags: string[];
	/** Newsletter (issue 052): whether the Guest receives news, and since
	 * when (the confirmation date). Null when never subscribed. */
	newsletter: { subscribed: boolean; since: string | null } | null;
}

export interface GuestListResult {
	guests: GuestRow[];
	total: number;
	page: number;
	pageCount: number;
}

export interface GuestReservation {
	id: string;
	eventTitleFr: string | null;
	eventTitleEn: string | null;
	seatingStart: string;
	/** The Event's clock. */
	timeZone: string;
	quantity: number;
	status: string;
	guestsArrived: number;
	paid: number;
	currency: string;
}

export interface GuestDetail extends GuestRow {
	/** The phone of the latest Reservation, null when it gave none. */
	phone: string | null;
	reservations: GuestReservation[];
	/** Private note and its last edit (issue 050), null when never saved. */
	notes: GuestNotesRecord | null;
}

const DEFAULT_PAGE_SIZE = 25;

interface GuestAggregates {
	email: string;
	name: string;
	/** Every name the Guest has booked under: the search finds any of them. */
	names: string[];
	visits: number;
	guestsArrived: number;
	noShows: number;
	lastVisit: Date | null;
	lastVisitTimeZone: string | null;
	upcoming: number;
}

const aggregateSelect = {
	email: emailExpr,
	name: sql<string>`(array_agg(${reservations.guestName} order by ${eventSessions.endTime} desc, ${reservations.createdAt} desc))[1]`,
	names: sql<string[]>`array_agg(distinct ${reservations.guestName})`,
	visits: sql<number>`count(*) filter (where ${visitExpr})::int`,
	guestsArrived: sql<number>`coalesce(sum(${arrivedExpr}) filter (where ${reservations.status} = 'confirmed' and ${overExpr}), 0)::int`,
	noShows: sql<number>`coalesce(sum(greatest(${reservations.quantity} - ${arrivedExpr}, 0)) filter (where ${countsNoShowsExpr}), 0)::int`,
	lastVisit: sql<Date | null>`max(${eventSessions.endTime}) filter (where ${visitExpr})`,
	lastVisitTimeZone: sql<string | null>`(array_agg((select ${events.timeZone} from ${events} where ${events.id} = ${eventSessions.eventId}) order by ${eventSessions.endTime} desc) filter (where ${visitExpr}))[1]`,
	upcoming: sql<number>`count(*) filter (where ${reservations.status} = 'confirmed' and not ${overExpr})::int`
};

/** What each Guest paid, per currency. */
async function amountsByEmail(): Promise<Map<string, GuestAmount[]>> {
	const [paid, rows] = await Promise.all([
		paidByReservation(),
		db.select({ id: reservations.id, email: emailExpr }).from(reservations).where(isGuestEmailExpr),
	]);
	const byEmail = new Map<string, GuestAmount[]>();
	for (const { id, email } of rows) {
		const amounts = paid.get(id);
		if (!amounts) continue;
		const list = byEmail.get(email);
		if (list) list.push(...amounts);
		else byEmail.set(email, [...amounts]);
	}
	return new Map([...byEmail].map(([email, list]) => [email, perCurrency(list)]));
}

const perCurrency = (amounts: GuestAmount[]): GuestAmount[] => sumByCurrency(amounts, (a) => a.amount);

/** Newsletter subscription by email (issue 052). */
async function newsletterByEmail(
	emails: string[]
): Promise<Map<string, { subscribed: boolean; since: string | null }>> {
	const map = new Map<string, { subscribed: boolean; since: string | null }>();
	if (emails.length === 0) return map;
	const rows = await db
		.select({
			email: subscribers.email,
			confirmedAt: subscribers.confirmedAt,
			unsubscribedAt: subscribers.unsubscribedAt,
		})
		.from(subscribers)
		.where(inArray(subscribers.email, emails));
	for (const row of rows) {
		map.set(row.email, {
			subscribed: row.confirmedAt !== null && row.unsubscribedAt === null,
			since: row.confirmedAt ? new Date(row.confirmedAt).toISOString() : null,
		});
	}
	return map;
}

/** Sort key for ordering by amount: the sum across currencies, ordering only. */
function amountTotal(amounts: GuestAmount[]): number {
	return amounts.reduce((sum, a) => sum + a.amount, 0);
}

/**
 * List the Guests: search by name or email, sorted by last visit (the
 * default), visits or net amount, paginated. With a search, the closest
 * come first, in that order otherwise.
 */
export async function listGuests(params: {
	search?: string;
	sort?: GuestSort;
	page?: number;
	pageSize?: number;
	/** Only Guests carrying this tag (issue 050). */
	tag?: string;
}): Promise<GuestListResult> {
	const search = params.search?.trim() ?? '';
	const sort: GuestSort = params.sort ?? 'last-visit';
	const pageSize = params.pageSize ?? DEFAULT_PAGE_SIZE;

	const rows = (await db
		.select(aggregateSelect)
		.from(reservations)
		.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
		.where(isGuestEmailExpr)
		.groupBy(emailExpr)) as GuestAggregates[];

	const amounts = await amountsByEmail();
	const tag = params.tag?.trim() ?? '';
	const tags = await tagsByEmail(rows.map((row) => row.email));
	const newsletter = await newsletterByEmail(rows.map((row) => row.email));

	let guests: GuestRow[] = rows.map((row) => ({
		email: row.email,
		name: row.name,
		visits: row.visits,
		guestsArrived: row.guestsArrived,
		noShows: row.noShows,
		amounts: amounts.get(row.email) ?? [],
		lastVisit: row.lastVisit ? new Date(row.lastVisit).toISOString() : null,
		lastVisitTimeZone: row.lastVisitTimeZone ?? DEFAULT_EVENT_TIME_ZONE,
		upcoming: row.upcoming,
		tags: tags.get(row.email) ?? [],
		newsletter: newsletter.get(row.email) ?? null
	}));

	guests = guests.filter((guest) => tag === '' || guest.tags.some((t) => t.toLowerCase() === tag.toLowerCase()));

	guests.sort((a, b) => {
		if (sort === 'visits') {
			if (b.visits !== a.visits) return b.visits - a.visits;
		} else if (sort === 'amount') {
			const diff = amountTotal(b.amounts) - amountTotal(a.amounts);
			if (diff !== 0) return diff;
		}
		// Default and tie-break: last visit, most recent first, then email.
		const aLast = a.lastVisit ?? '';
		const bLast = b.lastVisit ?? '';
		if (aLast !== bLast) return aLast < bLast ? 1 : -1;
		return a.email.localeCompare(b.email);
	});

	// Before the pages are cut, on every name the Guest has booked under.
	const names = new Map(rows.map((row) => [row.email, row.names]));
	guests = fuzzyFilter(guests, search, (guest) => [guest.email, ...(names.get(guest.email) ?? [])]);

	const total = guests.length;
	const pageCount = Math.max(1, Math.ceil(total / pageSize));
	const page = Math.min(Math.max(1, params.page ?? 1), pageCount);

	return { guests: guests.slice((page - 1) * pageSize, page * pageSize), total, page, pageCount };
}

interface GuestReservationHistoryRow {
	id: string;
	eventTitleFr: string | null;
	eventTitleEn: string | null;
	seatingStart: Date;
	timeZone: string;
	quantity: number;
	status: string;
	guestsArrived: number;
	currency: string;
}

/**
 * Null when the key is invalid or no Guest matches.
 */
export async function getGuest(key: string): Promise<GuestDetail | null> {
	const email = emailFromGuestKey(key);
	if (email === null) return null;

	const [aggregate] = (await db
		.select({
			...aggregateSelect,
			phone: sql<string | null>`(array_agg(${reservations.guestPhone} order by ${eventSessions.endTime} desc, ${reservations.createdAt} desc))[1]`
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
		.where(and(isGuestEmailExpr, sql`${emailExpr} = ${email}`))
		.groupBy(emailExpr)) as (GuestAggregates & { phone: string | null })[];
	if (!aggregate) return null;

	const history = await db
		.select({
			id: reservations.id,
			eventTitleFr: events.titleFr,
			eventTitleEn: events.titleEn,
			seatingStart: eventSessions.startTime,
			timeZone: events.timeZone,
			quantity: reservations.quantity,
			status: reservations.status,
			guestsArrived: arrivedExpr,
			currency: reservations.currency
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
		.innerJoin(events, eq(events.id, eventSessions.eventId))
		.where(and(isGuestEmailExpr, sql`${emailExpr} = ${email}`))
		.orderBy(sql`${eventSessions.startTime} desc`);

	const paid = await paidByReservation(history.map((row: { id: string }) => row.id));
	const notes = await getGuestNotes(email);
	const newsletter = (await newsletterByEmail([email])).get(email) ?? null;

	return {
		email: aggregate.email,
		name: aggregate.name,
		phone: aggregate.phone || null,
		visits: aggregate.visits,
		guestsArrived: aggregate.guestsArrived,
		noShows: aggregate.noShows,
		amounts: perCurrency([...paid.values()].flat()),
		lastVisit: aggregate.lastVisit ? new Date(aggregate.lastVisit).toISOString() : null,
		lastVisitTimeZone: aggregate.lastVisitTimeZone ?? DEFAULT_EVENT_TIME_ZONE,
		upcoming: aggregate.upcoming,
		tags: notes?.tags ?? [],
		newsletter,
		notes,
		reservations: history.map((row: GuestReservationHistoryRow) => ({
			...row,
			paid: paid.get(row.id)?.find((a) => a.currency === row.currency)?.amount ?? 0,
			seatingStart: new Date(row.seatingStart).toISOString()
		}))
	};
}

/** The URL-safe key for an email, exposed for pages linking to a Guest. */
export function guestKey(email: string): string | null {
	return guestKeyFromEmail(email);
}

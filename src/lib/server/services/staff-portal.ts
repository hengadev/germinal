/**
 * The Staff portal's single door (issue 015): every portal page load and
 * action asks this module, which loads the Event, its Days and the
 * Assignment, then delegates to the pure Staff access module. The UI only
 * reflects the answer.
 */
import { and, asc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { db } from '../db';
import { eventDays, eventServices, eventSessions, eventStaff, events, staffRoles } from '../db/schema';
import {
	staffAccess,
	activeDay,
	effectivePermissions,
	hasDayAhead,
	type StaffAccess,
	type StaffWho,
} from '#lib/staff/access.ts';
import { getStaffForEvent } from './event-staff';
import { isUuid } from '#lib/utils/uuid.ts';
import { clockOf } from '#lib/utils/event-time.ts';
import { venueLinesOf } from '#lib/utils/event-page.ts';
import type { StaffPermission } from '#lib/staff/permissions.ts';

/** The least the portal needs to know about the signed-in person. */
export interface StaffPortalUser {
	id: string;
	role: string;
}

const eventColumns = {
	id: events.id,
	titleEn: events.titleEn,
	titleFr: events.titleFr,
	timeZone: events.timeZone,
	startDate: events.startDate,
	endDate: events.endDate,
	visibility: events.visibility,
} as const;

export interface StaffPortalEvent {
	id: string;
	titleEn: string | null;
	titleFr: string | null;
	timeZone: string;
	startDate: Date | null;
	endDate: Date | null;
	visibility: 'draft' | 'private' | 'public';
}

/** Staff access for one Event, plus the Event and the Staff Role's name. */
export interface StaffEventAccess extends StaffAccess {
	event: StaffPortalEvent;
	staffRoleName: string | null;
	/** The Assignment's Staff Role, or null for an Admin. */
	staffRoleId: string | null;
}

/**
 * Resolve a user's access at an Event. Admins hold every permission at
 * every Event without an Assignment; a Staff member without an Assignment
 * there is refused.
 */
export async function getStaffEventAccess(
	user: StaffPortalUser,
	eventId: string,
	now: Date = new Date()
): Promise<StaffEventAccess> {
	if (!isUuid(eventId)) throw error(404, 'Événement introuvable');
	const [event] = await db
		.select(eventColumns)
		.from(events)
		.where(eq(events.id, eventId))
		.limit(1);
	if (!event) throw error(404, 'Événement introuvable');

	const dayRows = await db
		.select({ date: eventDays.date })
		.from(eventDays)
		.where(eq(eventDays.eventId, eventId))
		.orderBy(asc(eventDays.date));
	const dates = dayRows.map((d: { date: string }) => String(d.date));

	let who: StaffWho;
	let staffRoleName: string | null = null;
	let staffRoleId: string | null = null;
	if (user.role === 'admin') {
		who = { kind: 'admin' };
	} else {
		const [assignment] = await db
			.select({
				rolePermissions: staffRoles.permissions,
				granted: eventStaff.grantedPermissions,
				withdrawn: eventStaff.withdrawnPermissions,
				roleName: staffRoles.name,
				roleId: eventStaff.staffRoleId,
			})
			.from(eventStaff)
			.innerJoin(staffRoles, eq(eventStaff.staffRoleId, staffRoles.id))
			.where(and(eq(eventStaff.eventId, eventId), eq(eventStaff.userId, user.id)))
			.limit(1);
		if (!assignment) throw error(403, "Aucune affectation sur cet événement");
		who = {
			kind: 'assignment',
			rolePermissions: assignment.rolePermissions as StaffPermission[],
			granted: assignment.granted as StaffPermission[],
			withdrawn: assignment.withdrawn as StaffPermission[],
		};
		staffRoleName = assignment.roleName;
		staffRoleId = assignment.roleId;
	}

	return { event, staffRoleName, staffRoleId, ...staffAccess(who, dates, event.timeZone, now) };
}

/** Someone of the Event's team, as the portal names them to their colleagues. */
export interface StaffColleague {
	firstName: string;
	staffRoleName: string;
}

/**
 * Who, of the people assigned to the Event, holds a permission: the first one
 * assigned, for whoever does not hold it to turn to. Null when nobody does.
 */
export async function colleagueWith(eventId: string, permission: StaffPermission): Promise<StaffColleague | null> {
	const colleague = (await getStaffForEvent(eventId)).find(
		(assignment) =>
			// A closed account may still be assigned.
			assignment.user.role !== 'user' &&
			effectivePermissions({
				kind: 'assignment',
				rolePermissions: assignment.staffRole.permissions,
				granted: assignment.grantedPermissions,
				withdrawn: assignment.withdrawnPermissions,
			}).includes(permission)
	);
	return colleague ? { firstName: colleague.user.firstName, staffRoleName: colleague.staffRole.name } : null;
}

/** One row of the portal's Assignments list. */
export interface StaffEventListItem {
	event: StaffPortalEvent;
	/** The Event's Days, 'YYYY-MM-DD', in order. */
	days: string[];
	/** The Staff Role of the Assignment, or null for an Admin. */
	staffRoleName: string | null;
	/** A Day under way, something still to come, or nothing left. */
	when: 'now' | 'upcoming' | 'past';
}

/**
 * A user's Assignments with their Event, Days and Staff Role, upcoming
 * first then past. For an Admin, every Event with no role.
 */
export async function listStaffEvents(user: StaffPortalUser): Promise<StaffEventListItem[]> {
	if (user.role === 'admin') {
		const eventRows = await db.select(eventColumns).from(events).orderBy(asc(events.startDate));
		return withDays(eventRows, null);
	}

	const rows = await db
		.select({ event: eventColumns, roleName: staffRoles.name })
		.from(eventStaff)
		.innerJoin(events, eq(eventStaff.eventId, events.id))
		.innerJoin(staffRoles, eq(eventStaff.staffRoleId, staffRoles.id))
		.where(eq(eventStaff.userId, user.id))
		.orderBy(asc(events.startDate));
	return withDays(
		rows.map((r: { event: StaffPortalEvent; roleName: string | null }) => r.event),
		rows.map((r: { event: StaffPortalEvent; roleName: string | null }) => r.roleName)
	);
}

/**
 * The Events where `user` holds `permission`, with their Days, in the
 * list's order (upcoming first, then past). Admins hold every permission
 * at every Event. One batched rule, not one access lookup per Event.
 */
export async function listStaffEventsWithPermission(
	user: StaffPortalUser,
	permission: StaffPermission
): Promise<StaffEventListItem[]> {
	if (user.role === 'admin') return listStaffEvents(user);

	type PermissionRow = {
		event: StaffPortalEvent;
		rolePermissions: unknown;
		granted: unknown;
		withdrawn: unknown;
	};
	const rows: PermissionRow[] = await db
		.select({
			event: eventColumns,
			rolePermissions: staffRoles.permissions,
			granted: eventStaff.grantedPermissions,
			withdrawn: eventStaff.withdrawnPermissions,
		})
		.from(eventStaff)
		.innerJoin(events, eq(eventStaff.eventId, events.id))
		.innerJoin(staffRoles, eq(eventStaff.staffRoleId, staffRoles.id))
		.where(eq(eventStaff.userId, user.id))
		.orderBy(asc(events.startDate));

	const items = await withDays(
		rows.map((r) => r.event),
		rows.map(() => null)
	);
	const whoByEvent = new Map(
		rows.map(
			(r: PermissionRow) =>
				[
					r.event.id,
				{
						rolePermissions: r.rolePermissions as StaffPermission[],
						granted: r.granted as StaffPermission[],
						withdrawn: r.withdrawn as StaffPermission[],
					},
				] as const
		)
	);
	const now = new Date();
	// Keep the list's upcoming-then-past order, not the query's date order.
	const kept: StaffEventListItem[] = [];
	for (const item of items) {
		const who = whoByEvent.get(item.event.id);
		if (!who) continue;
		const asking: StaffWho = {
			kind: 'assignment',
			rolePermissions: who.rolePermissions,
			granted: who.granted,
			withdrawn: who.withdrawn,
		};
		if (staffAccess(asking, item.days, item.event.timeZone, now).can(permission)) kept.push(item);
	}
	return kept;
}

/** An Event the user can scan right now (issue 034). */
export interface ScanTarget {
	eventId: string;
	title: string;
}

/**
 * The Events whose Day is under way and where the user holds
 * `scan_check_in` (Admins: every Event), in the Assignments list's
 * order. The floating Scan button opens the scanner over the current
 * page for one of these (issue 034), with a picker when there are
 * several.
 */
export async function scanTargetsFor(
	user: StaffPortalUser,
	now: Date = new Date()
): Promise<ScanTarget[]> {
	const items = await listStaffEventsWithPermission(user, 'scan_check_in');
	const targets: ScanTarget[] = [];
	for (const item of items) {
		if (activeDay(item.days, item.event.timeZone, now) !== null) {
			targets.push({
				eventId: item.event.id,
				title: item.event.titleFr || item.event.titleEn || 'Événement sans titre'
			});
		}
	}
	return targets;
}

/** A Day under way whose Guests someone lets in. */
export interface DoorDay {
	eventId: string;
	/** 'YYYY-MM-DD'. */
	day: string;
}

/**
 * The Days under way whose Guests the user may let in, by scanning or by hand: those that
 * their phone may keep a copy of (the snapshot endpoint gives it on the same terms).
 */
export async function doorDaysFor(user: StaffPortalUser, now: Date = new Date()): Promise<DoorDay[]> {
	const items = await Promise.all([
		listStaffEventsWithPermission(user, 'scan_check_in'),
		listStaffEventsWithPermission(user, 'manual_check_in')
	]);
	const days = new Map<string, string>();
	for (const { event, days: eventDays } of items.flat()) {
		const day = activeDay(eventDays, event.timeZone, now);
		if (day !== null) days.set(event.id, day);
	}
	return [...days].map(([eventId, day]) => ({ eventId, day }));
}

/**
 * Whether a Day of one of the user's Events is under way (an Admin: of any
 * Event). On such a day the Admin and Staff apps open without their launch
 * screen: people are at work, the app goes straight to it.
 */
export async function hasDayUnderWay(
	user: StaffPortalUser,
	now: Date = new Date()
): Promise<boolean> {
	const items = await listStaffEvents(user);
	return items.some((item) => activeDay(item.days, item.event.timeZone, now) !== null);
}

/**
 * The Events each shortcut of the portal's header can start on, in the
 * Assignments list's order:
 * - « Nouvelle réservation »: `invite`, an Event with a Day still to come;
 * - « Fermer aux réservations »: `close_bookings`, the Day under way for a
 *   Staff member, a Day still to come for an Admin (as on the Event page);
 * - « Ajouter un walk-in »: `walk_in`, the Day under way.
 */
export interface HeaderActionTargets {
	invite: ScanTarget[];
	closeBookings: ScanTarget[];
	walkIn: ScanTarget[];
}

export async function headerActionTargetsFor(
	user: StaffPortalUser,
	now: Date = new Date()
): Promise<HeaderActionTargets> {
	const [invite, closeBookings, walkIn] = await Promise.all([
		listStaffEventsWithPermission(user, 'invite'),
		listStaffEventsWithPermission(user, 'close_bookings'),
		listStaffEventsWithPermission(user, 'walk_in')
	]);
	const underWay = (item: StaffEventListItem) =>
		activeDay(item.days, item.event.timeZone, now) !== null;
	const ahead = (item: StaffEventListItem) => hasDayAhead(item.days, item.event.timeZone, now);
	const target = (item: StaffEventListItem): ScanTarget => ({
		eventId: item.event.id,
		title: item.event.titleFr || item.event.titleEn || 'Événement sans titre'
	});
	return {
		invite: invite.filter(ahead).map(target),
		closeBookings: closeBookings.filter(user.role === 'admin' ? ahead : underWay).map(target),
		walkIn: walkIn.filter(underWay).map(target)
	};
}

async function withDays(
	eventRows: StaffPortalEvent[],
	roleNames: (string | null)[] | null
): Promise<StaffEventListItem[]> {
	const ids = eventRows.map((e) => e.id);
	const dayMap = new Map<string, string[]>();
	if (ids.length > 0) {
		const dayRows = await db
			.select({ eventId: eventDays.eventId, date: eventDays.date })
			.from(eventDays)
			.where(inArray(eventDays.eventId, ids))
			.orderBy(asc(eventDays.date));
		for (const row of dayRows) {
			const list = dayMap.get(row.eventId) ?? [];
			list.push(String(row.date));
			dayMap.set(row.eventId, list);
		}
	}

	const now = Date.now();
	const items = eventRows.map((event, i) => ({
		event,
		days: dayMap.get(event.id) ?? [],
		staffRoleName: roleNames ? roleNames[i] : null,
		when: whenOf(event, dayMap.get(event.id) ?? [], new Date(now)),
	}));
	// Upcoming and ongoing Events first, soonest first; then Events without
	// dates; then past ones, most recent first. An Event is past once its end
	// (or start, if it has no end) is behind us.
	const upcoming = items.filter((i) => endOf(i.event) !== null && endOf(i.event)! >= now);
	const undated = items.filter((i) => endOf(i.event) === null);
	const past = items.filter((i) => endOf(i.event) !== null && endOf(i.event)! < now).reverse();
	return [...upcoming, ...undated, ...past];
}

/** Read from the Days, on the Event's clock; from its dates when it has none. */
function whenOf(event: StaffPortalEvent, days: string[], now: Date): StaffEventListItem['when'] {
	if (activeDay(days, event.timeZone, now) !== null) return 'now';
	if (days.length > 0) return hasDayAhead(days, event.timeZone, now) ? 'upcoming' : 'past';
	const end = endOf(event);
	return end !== null && end < now.getTime() ? 'past' : 'upcoming';
}

function endOf(event: StaffPortalEvent): number | null {
	return (event.endDate ?? event.startDate)?.getTime() ?? null;
}

// ---------------------------------------------------------------------------
// When and where (the head of the Event page)
// ---------------------------------------------------------------------------

export interface StaffEventAbout {
	/** Each Day with the start of its Seatings, 'HH:MM' on the Event's clock. */
	days: { date: string; meals: { kind: 'lunch' | 'dinner'; times: string[] }[] }[];
	/** The place and its address in French, one line each; empty when the Event has none. */
	place: string[];
	/** Where today stands among the Days; null for an Event without any. */
	moment: 'before' | 'during' | 'after' | null;
}

/** What anyone of the team may read of an Event on any day: nothing about its Guests. */
export async function getStaffEventAbout(
	event: { id: string; timeZone: string },
	now: Date = new Date()
): Promise<StaffEventAbout> {
	const [[where], rows] = await Promise.all([
		db
			.select({
				locationEn: events.locationEn,
				locationFr: events.locationFr,
				venueNameEn: events.venueNameEn,
				venueNameFr: events.venueNameFr,
				streetAddressEn: events.streetAddressEn,
				streetAddressFr: events.streetAddressFr,
				districtEn: events.districtEn,
				districtFr: events.districtFr,
				cityEn: events.cityEn,
				cityFr: events.cityFr,
				postalCode: events.postalCode,
				countryEn: events.countryEn,
				countryFr: events.countryFr,
			})
			.from(events)
			.where(eq(events.id, event.id)),
		db
			.select({ date: eventDays.date, kind: eventServices.kind, startTime: eventSessions.startTime })
			.from(eventDays)
			.leftJoin(eventServices, eq(eventServices.dayId, eventDays.id))
			.leftJoin(eventSessions, eq(eventSessions.serviceId, eventServices.id))
			.where(eq(eventDays.eventId, event.id))
			.orderBy(asc(eventDays.date), asc(eventSessions.startTime)),
	]);

	const days: StaffEventAbout['days'] = [];
	for (const row of rows as { date: string; kind: 'lunch' | 'dinner' | null; startTime: Date | null }[]) {
		let day = days.find((d) => d.date === String(row.date));
		if (!day) days.push((day = { date: String(row.date), meals: [] }));
		if (!row.kind || !row.startTime) continue;
		let meal = day.meals.find((m) => m.kind === row.kind);
		if (!meal) day.meals.push((meal = { kind: row.kind, times: [] }));
		const time = clockOf(row.startTime, event.timeZone);
		if (!meal.times.includes(time)) meal.times.push(time);
	}

	const lines = venueLinesOf(where, 'fr');
	const location = where.locationFr || where.locationEn;
	const dates = days.map((d) => d.date);
	return {
		days,
		place: lines.length > 0 ? lines : location ? [location] : [],
		moment:
			dates.length === 0
				? null
				: activeDay(dates, event.timeZone, now) !== null
					? 'during'
					: hasDayAhead(dates, event.timeZone, now)
						? 'before'
						: 'after',
	};
}

// ---------------------------------------------------------------------------
// « Fermé aux réservations » (issue 039)
// ---------------------------------------------------------------------------

/** One Seating the close-bookings sheet (issue 039) offers. */
export interface StaffBookingSeating {
	id: string;
	/** The Seating's Day, 'YYYY-MM-DD'. */
	dayDate: string;
	/** Its Service (Déjeuner / Dîner), grouped by the sheet. */
	serviceId: string;
	serviceKind: 'lunch' | 'dinner';
	/** ISO start time. */
	startTime: string;
	/** ISO end time: once it has passed, there is nothing left to close. */
	endTime: string;
	/** Whether the Seating is closed to bookings. */
	closed: boolean;
}

/**
 * The Seatings the close-bookings sheet may act on: for a Staff member,
 * the current Day's; for an Admin, every upcoming Seating of the Event
 * (grouped by Day in the sheet).
 */
export async function seatingsForBookingClosure(
	eventId: string,
	day: string | null,
	admin: boolean
): Promise<StaffBookingSeating[]> {
	const now = new Date();
	const conditions = [eq(eventSessions.eventId, eventId)];
	if (admin) {
		conditions.push(gte(eventSessions.startTime, now));
	} else {
		if (day === null) return [];
		conditions.push(eq(eventDays.date, day));
	}
	const rows = await db
		.select({
			id: eventSessions.id,
			dayDate: eventDays.date,
			serviceId: eventServices.id,
			serviceKind: eventServices.kind,
			startTime: eventSessions.startTime,
			endTime: eventSessions.endTime,
			bookingsClosedAt: eventSessions.bookingsClosedAt
		})
		.from(eventSessions)
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.where(and(...conditions))
		.orderBy(asc(eventDays.date), asc(eventSessions.startTime));
	return rows.map(
		(r: {
			id: string;
			dayDate: string;
			serviceId: string;
			serviceKind: 'lunch' | 'dinner';
			startTime: Date;
			endTime: Date;
			bookingsClosedAt: Date | null;
		}) => ({
			id: r.id,
			dayDate: String(r.dayDate),
			serviceId: r.serviceId,
			serviceKind: r.serviceKind,
			startTime: r.startTime.toISOString(),
			endTime: r.endTime.toISOString(),
			closed: r.bookingsClosedAt !== null
		})
	);
}

/**
 * Close (or reopen) Seatings to online bookings (issue 039). Refuses a
 * Seating of another Event, and — for a Staff member, who may only act
 * during a Day — one of another Day than the current. Returns the ids
 * actually written to: closing leaves a Seating already closed as it is,
 * so that taking this closure back cannot reopen somebody else's.
 */
export async function setSeatingBookingsClosed(input: {
	eventId: string;
	seatingIds: string[];
	closed: boolean;
	actorId: string;
	/** A Staff member acts only on the current Day's Seatings. */
	day: string | null;
	admin: boolean;
	/** Reopen only what this person closed at that instant, and nobody has closed since. */
	closedAt?: Date;
}): Promise<{ ok: true; written: string[]; at: Date } | { ok: false; error: string }> {
	if (input.seatingIds.length === 0) return { ok: false, error: 'Aucune séance choisie.' };
	if (!input.admin && input.day === null) {
		return { ok: false, error: "Aucun jour en cours : impossible de fermer aux réservations." };
	}
	const conditions = [
		eq(eventSessions.eventId, input.eventId),
		inArray(eventSessions.id, input.seatingIds)
	];
	if (!input.admin) conditions.push(eq(eventDays.date, input.day!));
	const rows = await db
		.select({ id: eventSessions.id })
		.from(eventSessions)
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.where(and(...conditions));
	if (rows.length !== input.seatingIds.length) {
		return { ok: false, error: 'Séance introuvable pour cet événement.' };
	}
	const at = new Date();
	const only = input.closed
		? [isNull(eventSessions.bookingsClosedAt)]
		: input.closedAt
			? [eq(eventSessions.bookingsClosedAt, input.closedAt), eq(eventSessions.bookingsClosedBy, input.actorId)]
			: [];
	const written = await db
		.update(eventSessions)
		.set(
			input.closed
				? { bookingsClosedAt: at, bookingsClosedBy: input.actorId, updatedAt: at }
				: { bookingsClosedAt: null, bookingsClosedBy: null, updatedAt: at }
		)
		.where(and(inArray(eventSessions.id, input.seatingIds), ...only))
		.returning({ id: eventSessions.id });
	return { ok: true, written: written.map((r: { id: string }) => r.id), at };
}

// ---------------------------------------------------------------------------
// « Nouvelle réservation » (issue 040)
// ---------------------------------------------------------------------------

/** One upcoming published Seating the invitation sheet (issue 040) offers. */
export interface StaffInviteSeating {
	id: string;
	/** The Seating's Day, 'YYYY-MM-DD'. */
	dayDate: string;
	/** Its Service (Déjeuner / Dîner), grouped by the sheet. */
	serviceKind: 'lunch' | 'dinner';
	/** ISO start time. */
	startTime: string;
	/**
	 * Remaining capacity, or null when the Seating has no limit (ADR 0009).
	 * A full Seating (0) is still offered — issue 045 : a Comp may overflow
	 * it — and the sheet keeps marking it « Complet ».
	 */
	remaining: number | null;
}

/**
 * Every upcoming published Seating of an Event (issue 040): the invitation
 * sheet offers any of them, today first — unlike a Walk-in, an invitation
 * is not limited to the current Day.
 */
export async function upcomingSeatingsForInvitation(eventId: string): Promise<StaffInviteSeating[]> {
	const rows = await db
		.select({
			id: eventSessions.id,
			dayDate: eventDays.date,
			serviceKind: eventServices.kind,
			startTime: eventSessions.startTime,
			availableCapacity: eventSessions.availableCapacity
		})
		.from(eventSessions)
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.where(
			and(
				eq(eventSessions.eventId, eventId),
				eq(eventSessions.published, true),
				gte(eventSessions.startTime, new Date())
			)
		)
		.orderBy(asc(eventDays.date), asc(eventSessions.startTime));
	return rows.map(
		(r: {
			id: string;
			dayDate: string;
			serviceKind: 'lunch' | 'dinner';
			startTime: Date;
			availableCapacity: number | null;
		}) => ({
			id: r.id,
			dayDate: String(r.dayDate),
			serviceKind: r.serviceKind,
			startTime: r.startTime.toISOString(),
			remaining: r.availableCapacity
		})
	);
}

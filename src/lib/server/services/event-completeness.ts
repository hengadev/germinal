import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../db';
import { eventDays, eventDrinkCards, eventExtras, eventMenus, eventServices, eventSessions, reservations } from '../db/schema';
import {
	editorPortfolioWarnings,
	eventCompleteness,
	portfolioOnlyWarnings,
	savedEventWarnings,
	type EditorPortfolioEvent,
	type EditorWarningsEvent,
	type EventCompleteness,
	type WarningNamed,
	type WarningSeating,
	type WarningService,
} from '#lib/utils/event-warnings.ts';
import type { Visibility } from '#lib/utils/event-access.ts';
import { isPortfolioOnly } from '#lib/utils/event-access.ts';

/**
 * Draft completeness for the Events list (issue 013, ADR 0010): each
 * Draft's « À vérifier » warnings, computed with the editor's rules
 * (event-warnings.ts) and grouped by tab into the « n/5 » its row shows.
 * The whole list's Services and Seatings are read in two queries — never
 * one per Event.
 */

/** What the completeness reads off a listed Event: its row's texts, Booking
 * Window and Visuals, plus the Portfolio fields, with its media. */
export type CompletenessEvent = EditorWarningsEvent &
	EditorPortfolioEvent & {
		id: string;
		visibility: Visibility;
		isPortfolio: boolean;
		alreadyHeld?: boolean;
	};

/** Each Draft's completeness, by Event id; published Events are left out. */
export async function draftCompleteness(
	events: readonly CompletenessEvent[]
): Promise<Record<string, EventCompleteness>> {
	const drafts = events.filter((event) => event.visibility === 'draft');
	if (drafts.length === 0) return {};

	const ids = drafts.map((event) => event.id);
	const named = <T extends typeof eventMenus | typeof eventDrinkCards | typeof eventExtras>(table: T) =>
		db
			.select({ eventId: table.eventId, key: table.id, nameFr: table.nameFr, nameEn: table.nameEn })
			.from(table as typeof eventMenus)
			.where(inArray(table.eventId, ids));
	const [serviceRows, seatingRows, reservationRows, menuRows, drinkCardRows, extraRows] = await Promise.all([
		db
			.select({
				eventId: eventDays.eventId,
				serviceId: eventServices.id,
				date: sql<string>`${eventDays.date}::text`,
				kind: eventServices.kind,
				menuId: eventServices.menuId,
				priceAmount: eventServices.priceAmount,
			})
			.from(eventServices)
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.where(inArray(eventDays.eventId, ids)),
		db
			.select({ eventId: eventSessions.eventId, startTime: eventSessions.startTime })
			.from(eventSessions)
			.where(inArray(eventSessions.eventId, ids)),
		// Whether each Draft has ever taken a Reservation (issue 079): any
		// status counts, cancelled included. One query for the whole list,
		// never one per Event.
		db
			.selectDistinct({ eventId: eventSessions.eventId })
			.from(reservations)
			.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
			.where(inArray(eventSessions.eventId, ids)),
		named(eventMenus),
		named(eventDrinkCards),
		db
			.select({ eventId: eventExtras.eventId, key: eventExtras.id, nameFr: eventExtras.nameFr, nameEn: eventExtras.nameEn })
			.from(eventExtras)
			.where(and(inArray(eventExtras.eventId, ids), eq(eventExtras.active, true))),
	]);
	const namesOf = (rows: (WarningNamed & { eventId: string })[], eventId: string) =>
		rows.filter((row) => row.eventId === eventId);

	const servicesOf = new Map<string, WarningService[]>();
	for (const row of serviceRows) {
		const services = servicesOf.get(row.eventId) ?? [];
		services.push({
			serviceId: row.serviceId,
			date: row.date,
			kind: row.kind,
			menuId: row.menuId,
			priceAmount: row.priceAmount,
		});
		servicesOf.set(row.eventId, services);
	}
	const seatingsOf = new Map<string, WarningSeating[]>();
	for (const row of seatingRows) {
		const seatings = seatingsOf.get(row.eventId) ?? [];
		seatings.push({ startTime: row.startTime });
		seatingsOf.set(row.eventId, seatings);
	}

	const withReservations = new Set(reservationRows.map((row: { eventId: string }) => row.eventId));

	const completeness: Record<string, EventCompleteness> = {};
	for (const event of drafts) {
		// The Portfolio list joins the warnings only for a Portfolio Event,
		// as in the editor (a Draft rarely is one).
		const warnings = [
			...savedEventWarnings(event, servicesOf.get(event.id) ?? [], seatingsOf.get(event.id) ?? [], {}, {
				menus: namesOf(menuRows, event.id),
				drinkCards: namesOf(drinkCardRows, event.id),
				extras: namesOf(extraRows, event.id),
			}),
			...(event.isPortfolio ? editorPortfolioWarnings(event) : []),
		];
		// A Portfolio-only Event (issue 079): past and never a Reservation —
		// only its project page's warnings count, over the reduced 4 tabs.
		const seatings = seatingsOf.get(event.id) ?? [];
		const lastSeatingStart = seatings.reduce<Date | null>(
			(latest, seating) => (latest === null || seating.startTime > latest ? seating.startTime : latest),
			null
		);
		const portfolioOnly = isPortfolioOnly(
			{ lastSeatingStart, hasReservations: withReservations.has(event.id), alreadyHeld: event.alreadyHeld },
			new Date()
		);
		completeness[event.id] = eventCompleteness(
			portfolioOnly ? portfolioOnlyWarnings(warnings) : warnings,
			{ isPortfolio: event.isPortfolio, portfolioOnly }
		);
	}
	return completeness;
}

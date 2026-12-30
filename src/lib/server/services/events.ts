import { db } from '../db';
import { recordAuditLogIn } from './audit-log.ts';
import { events, media, eventSessions, eventDays, reservations } from '../db/schema';
import { eq, ne, desc, and, inArray, isNull, sql, or, ilike, type SQL } from 'drizzle-orm';
import type { Event, CreateEventInput, UpdateEventInput } from '#lib/types/events.ts';
import {
	parsePagination,
	calculatePagination,
	createPaginatedResponse,
	type PaginatedResponse,
} from '#lib/utils/pagination.ts';
import { logger } from '#lib/server/logger.ts';
import { cannotDeleteEvent } from '#lib/utils/event-deletion.ts';
import { invalidateCacheTags, CACHE_TAGS } from '#lib/server/cache.ts';
import { canBeSpotlight, canJoinPortfolio, type Visibility } from '#lib/utils/event-access.ts';
import { withoutPracticalInfo, type WithoutPracticalInfo } from '#lib/utils/practical-info.ts';
import { withProjectCover } from '#lib/utils/event-photos.ts';
import type { EventWithMedia } from '#lib/types/events.ts';
import { lastSeatingStartOf, listedEventsCondition, toAccessEvent, upcomingEventsCondition } from './event-access';

/**
 * The Event columns every loader outside the admin reads: all but Internal
 * Notes (issue 039), which only Admins ever see. Listings, the Spotlight
 * and the public Event page go through this, so the notes never reach a
 * Guest or a Staff member.
 */
export const PUBLIC_EVENT_COLUMNS = { internalNotes: false } as const;

/**
 * Events, newest first, paged. `listedOnly` (the default) keeps the Events
 * Event access lets be listed publicly — the Portfolio, of any Visibility
 * except Draft (issues 030 and 044); the admin passes false. A listed page
 * is public: its Events leave without their Practical Info (issue 040),
 * and each is shown with its project cover — the Event Photos' cover,
 * falling back to the Visual one (issue 045).
 */
export async function getAllEvents(options: {
	listedOnly?: boolean;
	excludeSpotlight?: boolean;
	page?: number;
	limit?: number;
	cursor?: string;
	search?: string;
	/** Only the Events of this Visibility (the admin list's filter). */
	visibility?: Visibility;
	/** Only the Portfolio Events (the admin list's filter). */
	portfolioOnly?: boolean;
}) {
	const { listedOnly = true, excludeSpotlight = false, page = 1, limit = 20, search, visibility, portfolioOnly = false } = options;

	// Build where clause
	let whereClause: SQL | undefined = undefined;
	if (listedOnly) {
		whereClause = listedEventsCondition();
	}

	if (visibility) {
		const visibilityClause = eq(events.visibility, visibility);
		whereClause = whereClause ? and(whereClause, visibilityClause) : visibilityClause;
	}

	if (portfolioOnly) {
		const portfolioClause = eq(events.isPortfolio, true);
		whereClause = whereClause ? and(whereClause, portfolioClause) : portfolioClause;
	}

	if (excludeSpotlight) {
		const spotlightClause = eq(events.isSpotlight, false);
		whereClause = whereClause ? and(whereClause, spotlightClause) : spotlightClause;
	}

	// Add search filter
	if (search && search.trim()) {
		const searchTerm = `%${search.trim()}%`;
		const searchCondition = or(
			ilike(events.titleEn, searchTerm),
			ilike(events.titleFr, searchTerm),
			ilike(events.descriptionEn, searchTerm),
			ilike(events.descriptionFr, searchTerm)
		);
		whereClause = whereClause ? and(whereClause, searchCondition) : searchCondition;
	}

	// Count total events for pagination
	const totalQuery = db.select({ count: sql<number>`count(*)::int` }).from(events).where(whereClause);
	const totalResult = await totalQuery;
	const total = totalResult[0]?.count ?? 0;

	// Fetch paginated events
	const paginatedEvents = await db.query.events.findMany({
		where: whereClause,
		orderBy: [desc(events.startDate)],
		limit,
		offset: (page - 1) * limit,
		columns: PUBLIC_EVENT_COLUMNS,
		with: {
			coverMedia: true,
			coverVideo: true,
			media: true,
		},
	});

	// Calculate pagination metadata
	const pagination = calculatePagination(page, limit, total);

	// Create response — a public listing never carries Practical Info, and
	// shows each project with its Event Photos' cover.
	const publicEvents = listedOnly
		? paginatedEvents.map((event: (typeof paginatedEvents)[number]) => withProjectCover(withoutPracticalInfo(event)))
		: paginatedEvents;
	return createPaginatedResponse(publicEvents, pagination);
}

/**
 * Mark the Event as just modified: a save in any editor tab, even one that
 * only writes its Days, Seatings, prices or Visuals. The Events list sorts
 * by it, and an editor opened before knows by it that the Event has changed.
 * Answers with that time, or null when there is no such Event.
 */
export async function touchEvent(id: string): Promise<Date | null> {
	const [event] = await db.update(events).set({ updatedAt: laterThanLastChange() }).where(eq(events.id, id)).returning({ changedAt: events.updatedAt });
	return event?.changedAt ?? null;
}

/** Now, and never the time that is there: two changes in the same millisecond stay apart. */
const laterThanLastChange = () =>
	sql`greatest(${new Date().toISOString()}::timestamptz, date_trunc('milliseconds', ${events.updatedAt}) + interval '1 millisecond')`;

/** When the Event last changed, or null when there is no such Event. */
export async function eventChangedAt(id: string): Promise<Date | null> {
	const [event] = await db.select({ changedAt: events.updatedAt }).from(events).where(eq(events.id, id)).limit(1);
	return event?.changedAt ?? null;
}

/** `mark`: the save may go, and is alone to. `changedAt`: the Event has changed
 * since. Neither: the Event is a Draft, which nothing holds back (ADR 0010). */
export type EventSaveClaim = { mark: string } | { changedAt: Date } | null;

/**
 * Before a save from an editor that shows the Event as it was at `known`: is that still
 * what a published Event holds? Compared and marked changed in one statement, so that of
 * two saves at the same moment only one goes. A page gets milliseconds where the database
 * keeps microseconds: what is compared is what the page was given.
 */
export async function claimEventSave(id: string, known: Date): Promise<EventSaveClaim> {
	const [claimed] = await db
		.update(events)
		// The microsecond tells this mark from any time that a save writes.
		.set({ updatedAt: sql`${laterThanLastChange()} + interval '1 microsecond'` })
		.where(
			and(
				eq(events.id, id),
				ne(events.visibility, 'draft'),
				sql`date_trunc('milliseconds', ${events.updatedAt}) = ${known.toISOString()}::timestamptz`
			)
		)
		.returning({ mark: sql<string>`${events.updatedAt}::text` });
	if (claimed) return claimed;
	const [event] = await db
		.select({ visibility: events.visibility, changedAt: events.updatedAt })
		.from(events)
		.where(eq(events.id, id))
		.limit(1);
	return !event || event.visibility === 'draft' ? null : { changedAt: event.changedAt };
}

/** A claimed save was refused: the Event has not changed after all. Answers with the time
 * of its last change, another one if the save had already written something. */
export async function releaseEventSave(id: string, known: Date, mark: string): Promise<Date | null> {
	await db
		.update(events)
		.set({ updatedAt: known })
		.where(and(eq(events.id, id), sql`${events.updatedAt} = ${mark}::timestamptz`));
	return eventChangedAt(id);
}

/** Event ids are random UUIDs and public URLs carry them (ADR 0007). */
const EVENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One Event by id, without its Internal Notes (issue 039) unless the
 * caller is the admin editor and asks for them with `withInternalNotes`.
 */
export async function getEventById(id: string, options: { withInternalNotes?: boolean } = {}) {
  // Anything that is not a UUID cannot be an Event: not found, rather than
  // a database error on the cast.
  if (!EVENT_ID.test(id)) {
    throw new Error('Cet événement n’existe plus. Rechargez la page.');
  }

  const event = await db.query.events.findFirst({
    where: eq(events.id, id),
    columns: options.withInternalNotes ? undefined : PUBLIC_EVENT_COLUMNS,
    with: {
      coverMedia: true,
      coverVideo: true,
      media: {
        orderBy: [desc(media.createdAt)],
      },
    },
  });

  if (!event) {
    throw new Error('Cet événement n’existe plus. Rechargez la page.');
  }

  return event;
}

/** The French name of the Spotlight, when it is another Event than `id`. */
export async function getOtherSpotlight(id: string) {
  const [other] = await db.select({ titleFr: events.titleFr, titleEn: events.titleEn })
    .from(events)
    .where(and(eq(events.isSpotlight, true), ne(events.id, id)))
    .limit(1);
  return other ?? null;
}

/** The Spotlight as any public page sees it: its Event row with its
 * published Seatings, without its Practical Info (issue 040) or its
 * Internal Notes (PUBLIC_EVENT_COLUMNS, issue 039). */
export type SpotlightEvent = WithoutPracticalInfo<
	Omit<EventWithMedia, 'internalNotes'> & { eventSessions: (typeof eventSessions.$inferSelect)[] }
>;

/** The Spotlight, or null when there is none or Event access does not let
 * it be the Spotlight (issue 030). */
export async function getSpotlightEvent(): Promise<SpotlightEvent | null> {
  const spotlightEvent = await db.query.events.findFirst({
    where: eq(events.isSpotlight, true),
    columns: PUBLIC_EVENT_COLUMNS,
    with: {
      coverMedia: true,
      coverVideo: true,
      media: {
        orderBy: [desc(media.createdAt)],
      },
      eventSessions: {
        where: eq(eventSessions.published, true),
        orderBy: [eventSessions.startTime],
      },
    },
  });

  // Returns null if no spotlight event exists (valid state)
  // The Spotlight is public: it leaves without its Practical Info (issue 040).
  if (!spotlightEvent || !canBeSpotlight(toAccessEvent(spotlightEvent))) return null;
  return withoutPracticalInfo(spotlightEvent);
}

/**
 * « À venir » (issue 071): every Public Event with a published Seating
 * still ahead, soonest first — ordered by each Event's next published
 * Seating. Private Events are never listed; an Event leaves the list
 * once its last Seating has started. No Practical Info, unpaged.
 */
export async function getUpcomingEvents(now = new Date()): Promise<SpotlightEvent[]> {
  const rows = await db.query.events.findMany({
    where: upcomingEventsCondition(now),
    columns: PUBLIC_EVENT_COLUMNS,
    with: {
      coverMedia: true,
      coverVideo: true,
      eventSessions: {
        where: eq(eventSessions.published, true),
        orderBy: [eventSessions.startTime],
      },
    },
  });
  type UpcomingRow = (typeof rows)[number] & { eventSessions: { startTime: Date }[] };
  const nextOf = (e: UpcomingRow) =>
    e.eventSessions.find((s: { startTime: Date }) => s.startTime.getTime() > now.getTime())?.startTime.getTime() ?? Infinity;
  return (rows as UpcomingRow[])
    .sort((a, b) => nextOf(a) - nextOf(b))
    .map((e) => withoutPracticalInfo(e)) as unknown as SpotlightEvent[];
}

/** Does anything appear in « À venir » (issue 073)? A cheap existence
 * query for the menu link, by the same rule as {@link getUpcomingEvents}. */
export async function hasUpcomingEvents(now = new Date()): Promise<boolean> {
  const rows = await db.query.events.findMany({
    where: upcomingEventsCondition(now),
    columns: { id: true },
    limit: 1,
  });
  return rows.length > 0;
}

/**
 * Refused: making an Event that is not Public the Spotlight (issue 032,
 * ADR 0007). A Draft or Private Event can never be the Spotlight.
 */
export class SpotlightRequiresPublicError extends Error {
  constructor() {
    super('Seul un événement public peut être le Spotlight.');
    this.name = 'SpotlightRequiresPublicError';
  }
}

/**
 * Refused: adding an Event to the Portfolio before its last Seating has
 * started (issue 044, ADR 0007). A Private Event's link must never be
 * listed while its Event can still be booked, so an Event joins the
 * Portfolio only once it is over.
 */
export class PortfolioRequiresOverEventError extends Error {
  constructor() {
    super('Seul un événement dont la dernière séance a commencé peut rejoindre le Portfolio.');
    this.name = 'PortfolioRequiresOverEventError';
  }
}

export async function createEvent(input: CreateEventInput, { actorId }: { actorId?: string } = {}) {
  const visibility = input.visibility ?? 'draft';
  if (input.isSpotlight && !canBeSpotlight({ visibility })) {
    throw new SpotlightRequiresPublicError();
  }
  // A new Event has no Seating yet, so its last one can never have started:
  // it cannot join the Portfolio at creation (issue 044).
  if (input.isPortfolio) {
    throw new PortfolioRequiresOverEventError();
  }

  return await db.transaction(async (tx: typeof db) => {
    // If new event is spotlight, unset any existing spotlight first
    const replacedEventId = actorId && input.isSpotlight ? await spotlightIdOf(tx) : undefined;
    if (input.isSpotlight) {
      await tx.update(events)
        .set({ isSpotlight: false, updatedAt: new Date() })
        .where(eq(events.isSpotlight, true));
    }

    const [event] = await tx.insert(events).values({
      titleEn: input.titleEn,
      titleFr: input.titleFr,
      descriptionEn: input.descriptionEn,
      descriptionFr: input.descriptionFr,
      subtitleEn: input.subtitleEn,
      subtitleFr: input.subtitleFr,
      startDate: input.startDate,
      endDate: input.endDate,
      locationEn: input.locationEn,
      locationFr: input.locationFr,
      venueNameEn: input.venueNameEn,
      venueNameFr: input.venueNameFr,
      streetAddressEn: input.streetAddressEn,
      streetAddressFr: input.streetAddressFr,
      districtEn: input.districtEn,
      districtFr: input.districtFr,
      cityEn: input.cityEn,
      cityFr: input.cityFr,
      postalCode: input.postalCode,
      countryEn: input.countryEn,
      countryFr: input.countryFr,
      // Time Zone of the venue (ADR 0006); the column defaults to Europe/Paris.
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      collaborators: input.collaborators,
      timings: input.timings,
      curatorEn: input.curatorEn,
      curatorFr: input.curatorFr,
      admissionInfoEn: input.admissionInfoEn,
      admissionInfoFr: input.admissionInfoFr,
      internalNotes: input.internalNotes,
      // Practical Info (issue 040): Ticket-holders only, never public.
      practicalInfoEn: input.practicalInfoEn,
      practicalInfoFr: input.practicalInfoFr,
      // Whether the booking form asks for Dietary Requirements (issue 041).
      askDietaryRequirements: input.askDietaryRequirements ?? false,
      // The Recap (issue 045): the Portfolio project page leads with it.
      recapEn: input.recapEn,
      recapFr: input.recapFr,
      venueCapacity: input.venueCapacity ?? null,
      // The Deposit rule; the columns default to full payment online.
      ...(input.depositType ? { depositType: input.depositType, depositValue: input.depositValue } : {}),
      coverMediaId: input.coverMediaId,
      visibility,
      isSpotlight: input.isSpotlight ?? false,
      alreadyHeld: input.alreadyHeld ?? false,
    }).returning();

    // Created as a Draft, nothing is shown yet: there is nothing to tell.
    if (actorId && visibility !== 'draft') {
      const line = { adminId: actorId, entityType: 'event', entityId: event.id };
      await recordAuditLogIn(tx, { ...line, action: 'event.publication', metadata: { before: null, after: visibility } });
      if (input.isSpotlight) {
        await recordAuditLogIn(tx, { ...line, action: 'event.spotlight', metadata: { enabled: true, replacedEventId } });
      }
    }

    invalidateCacheTags([CACHE_TAGS.EVENTS]);
    return event;
  });
}

/** The Event that is « à la une », read before another takes its place. */
async function spotlightIdOf(tx: typeof db): Promise<string | undefined> {
  const [current] = await tx.select({ id: events.id }).from(events).where(eq(events.isSpotlight, true)).limit(1);
  return current?.id;
}

export async function updateEvent(id: string, input: UpdateEventInput, { actorId }: { actorId?: string } = {}) {
  return await db.transaction(async (tx: typeof db) => {
    // Only a Public Event can be the Spotlight (issue 032): making any other
    // the Spotlight is refused, and moving the Spotlight to Draft or Private
    // clears it. The Portfolio (issue 044) is joined only once the Event's
    // last Seating has started; the server refuses it earlier.
    let spotlight = input.isSpotlight;
    // What the Journal compares with: locked, so that two saves at once do not tell it twice.
    let was: { visibility: Visibility; isSpotlight: boolean; isPortfolio: boolean } | undefined;
    const journals = !!actorId && (input.visibility !== undefined || input.isSpotlight !== undefined || input.isPortfolio !== undefined);
    if (journals || input.isSpotlight === true || input.visibility !== undefined || input.isPortfolio === true) {
      const query = tx.select({ visibility: events.visibility, isSpotlight: events.isSpotlight, isPortfolio: events.isPortfolio })
        .from(events)
        .where(eq(events.id, id))
        .limit(1);
      const [current] = journals ? await query.for('update') : await query;
      if (journals) was = current;
      if (!current) {
        throw new Error('Cet événement n’existe plus. Rechargez la page.');
      }
      const visibility = input.visibility ?? current.visibility;
      if (!canBeSpotlight({ visibility })) {
        if (input.isSpotlight === true) throw new SpotlightRequiresPublicError();
        spotlight = false;
      }
      if (input.isPortfolio === true) {
        const event = toAccessEvent({
          visibility,
          isPortfolio: true,
          lastSeatingStart: await lastSeatingStartOf(tx, id),
        });
        if (!canJoinPortfolio(event, new Date())) throw new PortfolioRequiresOverEventError();
      }
    }

    // If event is being set to spotlight, unset others
    const replacedEventId = was && spotlight === true && !was.isSpotlight ? await spotlightIdOf(tx) : undefined;
    if (spotlight === true) {
      await tx.update(events)
        .set({ isSpotlight: false, updatedAt: new Date() })
        .where(and(
          eq(events.isSpotlight, true),
          sql`id != ${id}`
        ));
    }

    // Once an Event has Days, startDate/endDate are derived from them
    // (ADR 0005) and recomputed whenever its Seatings change — a hand-edited
    // value is ignored so it can never diverge from the schedule. An Event
    // with no Days yet keeps its hand-entered window.
    const [day] = await tx.select({ id: eventDays.id })
      .from(eventDays)
      .where(eq(eventDays.eventId, id))
      .limit(1);
    const withSpotlight = spotlight === undefined ? input : { ...input, isSpotlight: spotlight };
    // The Time Zone only changes through changeEventTimeZone, which moves
    // the Seatings' instants with it (ADR 0006).
    const { timeZone: _timeZone, ...fields } = withSpotlight;
    const { startDate: _startDate, endDate: _endDate, ...rest } = fields;
    const writable = day ? rest : fields;

    const [updated] = await tx.update(events)
      .set({
        ...writable,
        updatedAt: new Date()
      })
      .where(eq(events.id, id))
      .returning();

    if (!updated) {
      throw new Error('Cet événement n’existe plus. Rechargez la page.');
    }

    if (actorId && was) {
      const line = { adminId: actorId, entityType: 'event', entityId: id };
      if (input.visibility !== undefined && input.visibility !== was.visibility) {
        await recordAuditLogIn(tx, { ...line, action: 'event.publication', metadata: { before: was.visibility, after: input.visibility } });
      }
      if (spotlight !== undefined && spotlight !== was.isSpotlight) {
        await recordAuditLogIn(tx, { ...line, action: 'event.spotlight', metadata: { enabled: spotlight, replacedEventId } });
      }
      if (input.isPortfolio != null && input.isPortfolio !== was.isPortfolio) {
        await recordAuditLogIn(tx, { ...line, action: 'event.portfolio', metadata: { enabled: input.isPortfolio } });
      }
    }

    invalidateCacheTags([CACHE_TAGS.EVENTS]);
    return updated;
  });
}

/** An Event with Reservations stays, whatever their state: they hold money and names to account for. */
export class EventHasReservationsError extends Error {
  constructor(readonly reservations: number) {
    super(cannotDeleteEvent(reservations));
    this.name = 'EventHasReservationsError';
  }
}

/** How many Reservations each Event has, whatever their state; an Event without any is absent. */
export async function countReservationsOfEvents(eventIds: string[], tx: typeof db = db): Promise<Record<string, number>> {
  if (eventIds.length === 0) return {};
  const rows: { eventId: string; count: number }[] = await tx
    .select({ eventId: eventSessions.eventId, count: sql<number>`count(*)::int` })
    .from(reservations)
    .innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
    .where(inArray(eventSessions.eventId, eventIds))
    .groupBy(eventSessions.eventId);
  return Object.fromEntries(rows.map((row) => [row.eventId, row.count]));
}

/**
 * Delete an Event without any Reservation, with everything that is only its own, the files
 * of its photos included. Returns its names, or null when it is already gone.
 */
export async function deleteEvent(id: string) {
  const done = await db.transaction(async (tx: typeof db) => {
    const [event] = await tx.select({ titleFr: events.titleFr, titleEn: events.titleEn })
      .from(events).where(eq(events.id, id)).for('update');
    if (!event) return null;
    // A booking locks its Seating: with all of them held, none can arrive between the count and
    // the deletion, and one already on its way is waited for, then counted.
    await tx.select({ id: eventSessions.id }).from(eventSessions).where(eq(eventSessions.eventId, id)).for('update');
    const count = (await countReservationsOfEvents([id], tx))[id];
    if (count) throw new EventHasReservationsError(count);
    // No constraint ties a media to its Event: its photos leave here, or never.
    const files: { s3Key: string }[] = await tx.delete(media).where(eq(media.eventId, id)).returning({ s3Key: media.s3Key });
    await tx.delete(events).where(eq(events.id, id));
    return { event, files };
  });
  if (!done) return null;

  // After the commit: a file cannot be brought back if the deletion is undone.
  const { deleteFromS3 } = await import('./s3');
  await Promise.all(done.files.map(({ s3Key }) =>
    deleteFromS3(s3Key).catch((err) => logger.warn({ err, s3Key }, 'A deleted Event’s file is still in storage'))
  ));
  return done.event;
}

export async function setEventCoverMedia(eventId: string, mediaId: string) {
  await db.update(media)
    .set({ isCover: false })
    .where(and(
      eq(media.eventId, eventId),
      eq(media.isCover, true)
    ));

  const [updated] = await db.update(events)
    .set({ coverMediaId: mediaId, updatedAt: new Date() })
    .where(eq(events.id, eventId))
    .returning();

  if (!updated) {
    throw new Error('Cet événement n’existe plus. Rechargez la page.');
  }

  return updated;
}

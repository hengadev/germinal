import { getAllEvents, getEventById } from '#lib/server/services/events.ts';
import { dayOf, serviceKindOf } from '#lib/utils/event-time.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { buildSchedule, publicScheduleOf } from '#lib/server/services/public-schedule.ts';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import type { EventWithMedia } from '#lib/types/events.ts';
import { seatingTitlesWithFallback } from '#lib/utils/seating-title.ts';
import { toAccessEvent, toAccessSeating } from '#lib/server/services/event-access.ts';
import { eventAccess, isIndexed, seatingAvailability, viewerOf, type AccessEvent } from '#lib/utils/event-access.ts';
import { withoutPracticalInfo } from '#lib/utils/practical-info.ts';
import { projectCover, projectStream, visualsOf } from '#lib/utils/event-photos.ts';
import { loadBookableExtras } from '#lib/server/services/event-extras.ts';
import { isTwilioEnabled } from '#lib/server/services/sms.ts';
import { menusOfEvent } from '#lib/server/services/event-menus.ts';

/**
 * A Portfolio Event's page is its project (issue 045, ADR 0007): the
 * Recap, the Event Photos, credits, dates and venue. It leaves without the
 * announcement texts, Visuals, Seatings and prices, which the project page
 * never shows.
 */
function projectPage<E extends {
  media?: { id: string; role?: 'visual' | 'event_photo' | null; isCover?: boolean | null }[] | null;
  coverMedia?: { id: string } | null;
}>(event: E, days: string[], menus?: { menuServices: unknown[]; menus: unknown[]; drinkServices?: unknown[]; drinkCards?: unknown[] }) {
  const {
    descriptionEn: _descriptionEn,
    descriptionFr: _descriptionFr,
    subtitleEn: _subtitleEn,
    subtitleFr: _subtitleFr,
    admissionInfoEn: _admissionInfoEn,
    admissionInfoFr: _admissionInfoFr,
    timings: _timings,
    media,
    coverMedia,
    coverVideo: _coverVideo,
    ...rest
  } = event as E & Record<string, unknown>;
  const cover = projectCover({ media, coverMedia }) as NonNullable<E['media']>[number] | E['coverMedia'] | null;
  return {
    project: {
      ...(rest as Omit<E, 'media' | 'coverMedia' | 'coverVideo'>),
      // The project cover: the Event Photos' cover, else the Visual one.
      cover,
      // The photo stream (issue 084): the cover, then the videos, then the
      // other photos.
      eventPhotos: projectStream(cover, media) as NonNullable<E['media']>,
      days,
      // The Menus its Services offered (issue 083), as raw rows localized
      // by `projectPage` — and its Drinks cards (issues 086, 087).
      ...(menus ?? { menuServices: [], menus: [] }),
    },
  };
}

/** The Event as its announcement shows it: with its Visuals only, never
 * its Event Photos (issue 045). */
function onlyVisuals<E extends { media?: { id: string; role?: 'visual' | 'event_photo' | null }[] | null }>(event: E): E {
  return { ...event, media: visualsOf(event.media) };
}

/** The Event's Days (`YYYY-MM-DD`), first to last. */
async function eventDaysOf(eventId: string): Promise<string[]> {
  const { db } = await import('#lib/server/db/index.ts');
  const { eventDays } = await import('#lib/server/db/schema.ts');
  const { asc, eq, sql } = await import('drizzle-orm');
  const rows: { date: string }[] = await db
    .select({ date: sql<string>`${eventDays.date}::text` })
    .from(eventDays)
    .where(eq(eventDays.eventId, eventId))
    .orderBy(asc(eventDays.date));
  return rows.map((row) => row.date);
}

/** Whether the Event has ever taken a Reservation, any status (078). */
async function eventHasReservations(eventId: string): Promise<boolean> {
	const { db } = await import('#lib/server/db/index.ts');
	const { reservations, eventSessions } = await import('#lib/server/db/schema.ts');
	const { eq } = await import('drizzle-orm');
	const [row] = await db
		.select({ id: reservations.id })
		.from(reservations)
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.where(eq(eventSessions.eventId, eventId))
		.limit(1);
	return row !== undefined;
}

// « Projets » lists every project on one page.
const PROJECTS_LIMIT = 100;

/**
 * The project listed after this one on « Projets », wrapping to the first,
 * for the project page's « Projet suivant ». Null without another project.
 */
async function nextProjectOf(eventId: string) {
  const { data } = await getAllEvents({ listedOnly: true, portfolioOnly: true, page: 1, limit: PROJECTS_LIMIT });
  const projects = data as EventWithMedia[];
  if (projects.length < 2) return null;
  const index = projects.findIndex((e) => e.id === eventId);
  const next = projects[(index + 1) % projects.length];
  return {
    id: next.id,
    titleEn: next.titleEn,
    titleFr: next.titleFr,
    cover: projectCover(next),
    startDate: next.startDate,
    endDate: next.endDate,
    timeZone: next.timeZone,
  };
}

/**
 * A Private Event's page is reachable by its link but never indexed
 * (issue 032): it answers with `X-Robots-Tag: noindex`, and the page adds
 * the matching robots meta from `indexed`.
 */
function robots(event: AccessEvent, setHeaders: (headers: Record<string, string>) => void): boolean {
  const indexed = isIndexed(event);
  if (!indexed) setHeaders({ 'X-Robots-Tag': 'noindex' });
  return indexed;
}

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  const viewer = viewerOf(locals.user);
  const now = new Date();

  // Use mock data if enabled (no database required!)
  if (USE_MOCK_DATA) {
    const event = MOCK_EVENTS.find((e) => e.id === params.id);
    const access = event && eventAccess(event, viewer);
    if (!event || !access?.visible) {
      throw error(404, 'Event not found');
    }
    const view = access.view;
    const indexed = robots(event, setHeaders);
    if (view === 'portfolio') {
      const days = [...new Set(MOCK_SESSIONS.filter((s) => s.eventId === event.id).map((s) => dayOf(s.startTime, event.timeZone)))].sort();
      return { view, indexed, ...projectPage(withoutPracticalInfo(event), days), event: null, schedule: [], sessions: [] };
    }
    const rows = MOCK_SESSIONS
      .filter((s) => s.eventId === event.id && s.published)
      .map((s) => ({
        dayDate: dayOf(s.startTime, event.timeZone),
        serviceKind: serviceKindOf(s.startTime, event.timeZone),
        item: {
          id: s.id,
          // Mock mode has no Services table: one synthetic Service per Day and meal.
          serviceId: `${dayOf(s.startTime, event.timeZone)}:${serviceKindOf(s.startTime, event.timeZone)}`,
          ...seatingTitlesWithFallback(s, { timeZone: event.timeZone }),
          descriptionEn: (s as any).descriptionEn ?? null,
          descriptionFr: (s as any).descriptionFr ?? null,
          startTime: s.startTime.toISOString(),
          endTime: s.endTime.toISOString(),
          priceAmount: s.priceAmount,
          currency: s.currency,
          availableCapacity: s.availableCapacity,
          totalCapacity: s.totalCapacity,
          allowWaitlist: s.allowWaitlist,
          badgeType: (s as any).badgeType ?? 'none',
          soldOut: s.availableCapacity === 0,
          isPast: s.startTime < now,
          ...seatingAvailability({
            event,
            seating: toAccessSeating(s, s.priceAmount === null ? null : { amount: s.priceAmount, currency: s.currency, legacy: false }),
            viewer,
            now,
          }),
        }
      }));
    // Mock Services have no Menu; their price is their first Seating's.
    const schedule = buildSchedule(rows, (_serviceId, items) => ({
      menu: null,
      drinks: null,
      priceAmount: items[0].priceAmount,
      currency: items[0].currency,
    }));
    return {
      project: null,
      // The public page never carries Practical Info (issue 040), and the
      // announcement shows only the Visuals (issue 045).
      event: onlyVisuals(withoutPracticalInfo(event)),
      indexed,
      schedule,
      sessions: rows.map((row) => row.item),
      // Mock Services have no Extras.
      extras: [],
      // Which page this is: the announcement, or the Admin preview of a
      // Draft (issue 033) — the banner and disabled booking hang off it.
      view,
    };
  }

  let event;
  try {
    event = await getEventById(params.id);
  } catch (err) {
    // Only an Event that is not there is « introuvable »: any other failure is ours, answers
    // 500 and reaches the server's log.
    if (err instanceof Error && ['Event not found', 'Cet événement n’existe plus. Rechargez la page.'].includes(err.message)) error(404, 'Event not found');
    throw err;
  }
  // Event access (issue 030): an Event the viewer may not see is not found.
  let accessEvent = toAccessEvent(event);
  // The project preview (issue 081): only on the Admin-Draft path does the
  // load fetch what the Portfolio-only predicate needs — the last Seating
  // start and whether any Reservation exists.
  if (accessEvent.visibility === 'draft' && viewer.role === 'admin') {
    const { db } = await import('#lib/server/db/index.ts');
    const { lastSeatingStartOf } = await import('#lib/server/services/event-access.ts');
    accessEvent = {
      ...accessEvent,
      lastSeatingStart: await lastSeatingStartOf(db, event.id),
      hasReservations: await eventHasReservations(event.id),
    };
  }
  const access = eventAccess(accessEvent, viewer, now);
  if (!access.visible) {
    throw error(404, 'Event not found');
  }
  const indexed = robots(accessEvent, setHeaders);

  if (access.view === 'portfolio' || access.view === 'portfolio-preview') {
    // No Seatings, prices or booking on a project page (issue 045).
    const days = await eventDaysOf(event.id);
    const page = projectPage(withoutPracticalInfo(event), days, await menusOfEvent(event.id));
    return { view: access.view, indexed, project: { ...page.project, next: await nextProjectOf(event.id) }, event: null, schedule: [], sessions: [] };
  }

  const schedule = await publicScheduleOf(event.id, accessEvent, viewer, now);

  return {
    project: null,
    // The public page never carries Practical Info (issue 040) — not even
    // for the Admin previewing a Draft — and the announcement shows only
    // the Visuals, never the Event Photos (issue 045).
    // Each meal's Drinks card (issue 087) travels with its Menu, in the
    // schedule's Services.
    event: onlyVisuals(withoutPracticalInfo(event)),
    indexed,
    schedule,
    sessions: schedule.flatMap((day) => day.services.flatMap((service) => service.sessions)),
    // The Event's active Extras (issue 080), resolved to the page's
    // language by EventAnnouncement; the mock branch returns none.
    extras: await loadBookableExtras(event.id),
    // Whether a Guest who gives a phone number is really written to there.
    textMessages: isTwilioEnabled(),
    // Which page this is: the announcement, or the Admin preview of a
    // Draft (issue 033) — the banner and disabled booking hang off it.
    view: access.view
  };
};

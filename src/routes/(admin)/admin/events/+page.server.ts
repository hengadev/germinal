import type { PageServerLoad } from './$types';
import { logger } from '#lib/server/logger.ts';
import type { Actions } from '@sveltejs/kit';
import { fail, redirect } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { MOCK_EVENTS } from '#lib/mock-data.ts';
import type { EventWithMedia } from '#lib/types/events.ts';
import type { ServiceKind } from '#lib/utils/event-time.ts';
import { parsePickedDays, pickedDaysErrorMessage } from '#lib/server/services/event-schedule.ts';
import { parseVisibility } from '#lib/utils/event-access.ts';
import { PAST_EVENT, parsePaymentWay, startingDepositRule } from '#lib/utils/pricing.ts';
import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { EVENT_TEXT_FIELDS } from '#lib/server/services/event-draft.ts';
import type { EventCompleteness } from '#lib/utils/event-warnings.ts';
import { parseEventListSort, sortEventList } from '#lib/utils/event-list-sort.ts';
import { withProjectCover } from '#lib/utils/event-photos.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { eventStanding, type Standing } from '#lib/utils/event-standing.ts';

/** The list's filter: one Visibility, the Portfolio, or every Event. */
export type EventListFilter = 'all' | 'draft' | 'private' | 'public' | 'portfolio';

function parseFilter(value: string | null): EventListFilter {
    if (value === 'portfolio') return 'portfolio';
    return parseVisibility(value) ?? 'all';
}

const deleted = (event: { titleFr?: string | null; titleEn?: string | null }) =>
    `Événement « ${adminEventTitle(event)} » supprimé`;

export const load: PageServerLoad = async ({ url, locals }) => {
    requireAdmin(locals);
    // The search (`?q=`) is applied on the page, as it is typed.
    const filter = parseFilter(url.searchParams.get('filter'));
    const sort = parseEventListSort(url.searchParams.get('sort'));

    if (env.USE_MOCK_DATA) {
        // Mock mode - return all events, whatever their Visibility
        const filteredEvents = MOCK_EVENTS.filter((e) =>
            filter === 'all' ? true : filter === 'portfolio' ? e.isPortfolio : e.visibility === filter
        );

        const mockEvents = sortEventList(filteredEvents as unknown as EventWithMedia[], sort);
        return {
            events: mockEvents,
            // Mock mode has no Seatings nor Reservations.
            standings: Object.fromEntries(mockEvents.map((event) => [event.id, eventStanding(event, [])])) as Record<string, Standing>,
            reservationCounts: {} as Record<string, number>,
            servedKinds: {} as Record<string, ServiceKind[]>,
            // Mock mode has no Services or Seatings to grade a Draft with.
            completeness: {} as Record<string, EventCompleteness>,
            filter,
            sort,
        };
    }

    // Database mode - import and use actual database functions
    const { getAllEvents, countReservationsOfEvents } = await import('#lib/server/services/events.ts');
    const { getServedKindsByEventIds } = await import('#lib/server/services/event-duplicate.ts');
    // The list has no pagination: every Event shows, whatever the filter.
    const result = await getAllEvents({
        listedOnly: false,
        limit: 500,
        visibility: filter === 'all' || filter === 'portfolio' ? undefined : filter,
        portfolioOnly: filter === 'portfolio',
    });
    // A Portfolio project shows the cover chosen in « Portfolio », as on the
    // public site; so does an Event with no Visual cover (a Portfolio-only
    // Event has no « Visuels » tab).
    const eventsData = sortEventList(
        (result.data as EventWithMedia[]).map((event) =>
            event.isPortfolio || !event.coverMedia ? withProjectCover(event) : event
        ),
        sort
    );

    // Draft completeness (issue 013, ADR 0010): each Draft's « 3/5 ».
    const { draftCompleteness } = await import('#lib/server/services/event-completeness.ts');

    // Each in one query for the whole list.
    const { getSeatingFigures } = await import('#lib/server/services/attendance.ts');
    const ids = eventsData.map((event) => event.id);
    const [figures, reservationCounts] = await Promise.all([getSeatingFigures(ids), countReservationsOfEvents(ids)]);
    const seatings = Map.groupBy(figures, (seating) => seating.eventId);
    const now = new Date();

    return {
        events: eventsData,
        standings: Object.fromEntries(
            eventsData.map((event) => [event.id, eventStanding(event, seatings.get(event.id) ?? [], now)])
        ),
        reservationCounts,
        // The meals each Event serves: « Dupliquer » pre-ticks them (issue 046).
        servedKinds: await getServedKindsByEventIds(eventsData.map((event) => event.id)),
        completeness: await draftCompleteness(eventsData),
        filter,
        sort,
    };
};

export const actions: Actions = {
    /**
     * « Nouvel événement » (ADR 0010, issue 014): the answer to « how do your
     * clients pay? » creates an empty Draft with that Deposit rule, in the
     * default Time Zone, and opens its editor. Posted from the Events list and
     * the dashboard; never on a GET, so no prefetch creates one.
     */
    createEvent: async ({ request, locals }) => {
        requireAdmin(locals);
        const answer = (await request.formData()).get('payment');
        const isPast = answer === PAST_EVENT;
        // Over: it keeps the rule of any new Event, in case its dates turn out to be to come.
        const way = isPast ? 'online' : parsePaymentWay(answer);
        if (!way) return fail(400, { error: 'Choisissez comment vos clients paient.' });
        const deposit = startingDepositRule(way);

        let id: string;
        if (env.USE_MOCK_DATA) {
            id = crypto.randomUUID();
            const blank = Object.fromEntries(EVENT_TEXT_FIELDS.map((field) => [field, null]));
            MOCK_EVENTS.push({
                ...blank,
                startDate: null,
                endDate: null,
                timeZone: DEFAULT_EVENT_TIME_ZONE,
                coverMediaId: null,
                coverMedia: null,
                media: [],
                isPortfolio: false,
                id,
                visibility: 'draft',
                isSpotlight: false,
                depositType: deposit.type,
                depositValue: deposit.value,
                createdAt: new Date(),
                updatedAt: new Date(),
            } as unknown as typeof MOCK_EVENTS[number]);
        } else {
            const { createDraftEvent } = await import('#lib/server/services/event-draft.ts');
            try {
                id = await createDraftEvent({ timeZone: DEFAULT_EVENT_TIME_ZONE, depositType: deposit.type, depositValue: deposit.value });
            } catch (error) {
                logger.error({ err: error }, 'Error creating draft event');
                return fail(500, { error: 'La création de l’événement a échoué.' });
            }
        }

        // Its real dates come first: they open the Portfolio tab.
        throw redirect(303, `/admin/events/${id}${isPast ? '#dates-seances' : ''}`);
    },

    /**
     * Delete an event
     */
    deleteEvent: async ({ request, locals }) => {
        requireAdmin(locals);
        const formData = await request.formData();
        const id = formData.get('id');

        if (!id || typeof id !== 'string') {
            return fail(400, { error: 'Choisissez l’événement à supprimer.' });
        }

        if (env.USE_MOCK_DATA) {
            // Mock mode - remove from mock data array (not persisted)
            const eventIndex = MOCK_EVENTS.findIndex((e) => e.id === id);

            if (eventIndex === -1) {
                return fail(404, { error: 'Cet événement n’existe plus.' });
            }

            const event = MOCK_EVENTS[eventIndex];
            MOCK_EVENTS.splice(eventIndex, 1);

            return { success: deleted(event) };
        }

        // Database mode - use actual database functions
        const { deleteEvent, EventHasReservationsError } = await import('#lib/server/services/events.ts');

        try {
            const gone = await deleteEvent(id);
            if (!gone) return fail(404, { error: 'Cet événement n’existe plus.' });

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'event.delete',
                entityType: 'event',
                entityId: id,
            });

            return { success: deleted(gone) };
        } catch (error) {
            if (error instanceof EventHasReservationsError) {
                return fail(409, { error: error.message, reservations: error.reservations });
            }
            logger.error({ err: error }, 'Error deleting event');
            return fail(500, { error: 'La suppression de l’événement a échoué.' });
        }
    },

    /**
     * « Dupliquer » (issue 046): copy an Event onto the new Days picked in
     * the dialog, as a Draft, and open it. Posted from the Events list and
     * from the Event page.
     */
    duplicateEvent: async ({ request, locals }) => {
        requireAdmin(locals);
        const formData = await request.formData();
        const id = formData.get('id');
        if (!id || typeof id !== 'string') {
            return fail(400, { error: 'L’événement à dupliquer est requis.' });
        }

        const picked = parsePickedDays(formData.get('days')?.toString() ?? null);
        if (!picked.ok) {
            return fail(400, { error: pickedDaysErrorMessage(picked.reason) });
        }

        if (env.USE_MOCK_DATA) {
            return fail(400, { error: 'La duplication n’est pas disponible en mode démo.' });
        }

        const { duplicateEvent, DuplicateSourceMissingError } = await import('#lib/server/services/event-duplicate.ts');
        let copyId: string;
        try {
            copyId = await duplicateEvent(id, picked.days);
        } catch (error) {
            if (error instanceof DuplicateSourceMissingError) {
                return fail(404, { error: error.message });
            }
            logger.error({ err: error, eventId: id }, 'Error duplicating event');
            return fail(500, { error: 'La duplication de l’événement a échoué.' });
        }

        const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
        await recordAuditLog({
            adminId: locals.user!.id,
            action: 'event.duplicate',
            entityType: 'event',
            entityId: copyId,
            metadata: { sourceId: id },
        });

        throw redirect(303, `/admin/events/${copyId}`);
    }
};

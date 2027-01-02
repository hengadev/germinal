import { getUpcomingEvents } from '#lib/server/services/events.ts';
import { publicScheduleOf } from '#lib/server/services/public-schedule.ts';
import { toAccessEvent } from '#lib/server/services/event-access.ts';
import { logger } from '#lib/server/logger.ts';
import { MOCK_EVENTS, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { isUpcoming, viewerOf } from '#lib/utils/event-access.ts';
import { withoutPracticalInfo } from '#lib/utils/practical-info.ts';
import type { PageServerLoad } from './$types';
import type { EventWithMedia } from '#lib/types/events.ts';

// « À venir » (issue 073, 091): every upcoming Public Event on its own page,
// Spotlight included, soonest first. Each row also shows its price and its
// booking state, so each Event's schedule comes with it, without the Menus
// and Drinks cards the row never shows.
export const load: PageServerLoad = async ({ locals }) => {
    // Use mock data if enabled (no database required!)
    if (USE_MOCK_DATA) {
        logger.info('📦 Using mock data for a-venir');
        const now = new Date();
        const nextPublishedStart = (e: (typeof MOCK_EVENTS)[number]): Date | null => {
            const sessions = ((e as Record<string, unknown>).eventSessions ?? (e as Record<string, unknown>).sessions ?? []) as { published?: boolean; startTime?: unknown }[];
            const starts = sessions
                .filter((s) => s.published && s.startTime)
                .map((s) => new Date(s.startTime as string | Date))
                .filter((d) => d.getTime() > now.getTime())
                .sort((a, b) => a.getTime() - b.getTime());
            return starts[0] ?? null;
        };
        return {
            events: MOCK_EVENTS.filter((e) => isUpcoming(e, nextPublishedStart(e), now)).map((e) => withoutPracticalInfo(e)) as unknown as EventWithMedia[],
            schedules: {},
        };
    }

    const upcoming = await getUpcomingEvents();
    const viewer = viewerOf(locals.user);
    const now = new Date();
    const schedules: Record<string, Awaited<ReturnType<typeof publicScheduleOf>>> = {};
    for (const event of upcoming) {
        const schedule = await publicScheduleOf(event.id, toAccessEvent(event), viewer, now);
        schedules[event.id] = schedule.map((day) => ({
            ...day,
            services: day.services.map((service) => ({ ...service, menu: null, drinks: null })),
        }));
    }
    return { events: upcoming as unknown as EventWithMedia[], schedules };
};

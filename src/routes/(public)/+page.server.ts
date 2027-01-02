import { getAllEvents, getSpotlightEvent, getUpcomingEvents } from '#lib/server/services/events.ts';
import { logger } from '#lib/server/logger.ts';
import { getAllTalents } from '#lib/server/services/talents.ts';
import { MOCK_EVENTS, MOCK_TALENTS, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { canBeSpotlight, isListed, isUpcoming } from '#lib/utils/event-access.ts';
import { withoutPracticalInfo } from '#lib/utils/practical-info.ts';
import { withProjectCover } from '#lib/utils/event-photos.ts';
import { menusOfEvent } from '#lib/server/services/event-menus.ts';
import type { PageServerLoad } from './$types';
import type { EventWithMedia } from '#lib/types/events.ts';
import type { TalentWithMedia } from '#lib/types/talents.ts';

export const load: PageServerLoad = async () => {
    // Use mock data if enabled (no database required!)
    if (USE_MOCK_DATA) {
        logger.info('📦 Using mock data for events');
        const mockSpotlight = MOCK_EVENTS.find(e => e.isSpotlight && canBeSpotlight(e)) ?? null;
        // « À venir » (issue 071), by the same rule as the database path.
        // The mock Events carry no Seatings, so nothing is upcoming.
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
            // The gallery draws from the Portfolio (issue 044); the upcoming
            // event is the Spotlight, which the Portfolio never holds.
            // Neither carries Practical Info (issue 040).
            events: MOCK_EVENTS.filter(isListed).map((e) => withProjectCover(withoutPracticalInfo(e))) as unknown as EventWithMedia[],
            spotlightEvent: (mockSpotlight ? withoutPracticalInfo(mockSpotlight) : null) as unknown as EventWithMedia | null,
            talents: MOCK_TALENTS as unknown as TalentWithMedia[],
            heroImage: null,
            heroVideo: null,
            upcoming: MOCK_EVENTS.filter((e) => isUpcoming(e, nextPublishedStart(e), now)).map((e) => withoutPracticalInfo(e)) as unknown as EventWithMedia[],
            bandMenus: {},
        };
    }

    const { getSiteSettings } = await import('#lib/server/services/site-settings.ts');

    const [eventsResult, talentsResult, siteSettings, spotlightEvent, upcoming] = await Promise.all([
        getAllEvents({ listedOnly: true }),
        // All of them: the home page has no next page to show the others on.
        getAllTalents({ publishedOnly: true, limit: 1000 }),
        getSiteSettings(),
        getSpotlightEvent(),
        getUpcomingEvents(),
    ]);

    // The bands (issue 086): one or two projects, the same filter as the
    // page; with three or more the gallery shows and no Menu is loaded.
    const events = eventsResult.data as EventWithMedia[];
    const projects = events.filter((e) => e.isPortfolio && e.coverMedia && !e.isSpotlight);
    const bandMenus: Record<string, Pick<Awaited<ReturnType<typeof menusOfEvent>>, 'menuServices' | 'menus'>> = {};
    if (projects.length && projects.length < 3) {
        for (const project of projects) {
            const { menuServices, menus } = await menusOfEvent(project.id);
            bandMenus[project.id] = { menuServices, menus };
        }
    }

    return {
        events,
        talents: talentsResult.data as TalentWithMedia[],
        heroImage: siteSettings?.heroImage ?? null,
        heroVideo: siteSettings?.heroVideo ?? null,
        // The public Spotlight has no Practical Info (issue 040); the cards
        // read it like the mock branch's Events do.
        spotlightEvent: spotlightEvent as EventWithMedia | null,
        // « À venir » (issue 071): without Practical Info, soonest first.
        upcoming: upcoming as unknown as EventWithMedia[],
        // The raw Menus of each band's project, in the page's language later.
        bandMenus,
    };
};

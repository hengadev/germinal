import { getAllTalents, getTalentById } from '#lib/server/services/talents.ts';
import { getTalentCredits } from '#lib/server/services/talent-credits.ts';
import { getEventById } from '#lib/server/services/events.ts';
import { publicScheduleOf } from '#lib/server/services/public-schedule.ts';
import { toAccessEvent } from '#lib/server/services/event-access.ts';
import { MOCK_TALENTS, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { error } from '@sveltejs/kit';
import { viewerOf } from '#lib/utils/event-access.ts';
import { upcomingBookingOf } from '#lib/utils/event-page.ts';
import type { TalentCredit } from '#lib/utils/talent-credits.ts';
import type { PageServerLoad } from './$types';

/** A credit, with the booking state of an Event to come (null for a past one). */
type PageCredit = TalentCredit & { booking: ReturnType<typeof upcomingBookingOf> | null };

// A Talent's page (issue 093, board F2): the Talent, the projects credited to
// them (with the booking state of each Event to come), and the next published
// Talent in the list's order, which closes the page.
export const load: PageServerLoad = async ({ params, locals }) => {
  // An unpublished Talent is visible to the Admin only; anyone else gets 404.
  const viewer = viewerOf(locals.user);
  const isAdmin = viewer.role === 'admin';

  // Use mock data if enabled (no database required!)
  if (USE_MOCK_DATA) {
    const talent = MOCK_TALENTS.find((t) => t.id === params.id);
    if (!talent || (!talent.published && !isAdmin)) {
      throw error(404, 'Talent not found');
    }
    return { talent, credits: [] as PageCredit[], next: null, heroPage: true, flushFooter: false };
  }

  let talent;
  try {
    talent = await getTalentById(params.id);
  } catch {
    throw error(404, 'Talent not found');
  }
  if (!talent.published && !isAdmin) {
    throw error(404, 'Talent not found');
  }

  const now = new Date();
  const [allCredits, list] = await Promise.all([
    getTalentCredits(now),
    getAllTalents({ publishedOnly: true, page: 1, limit: 200 }),
  ]);

  // Each Event to come carries the booking state its own page shows.
  const credits = await Promise.all(
    (allCredits[talent.id] ?? []).map(async (credit): Promise<PageCredit> => {
      if (!credit.upcoming) return { ...credit, booking: null };
      const event = await getEventById(credit.eventId);
      const schedule = await publicScheduleOf(credit.eventId, toAccessEvent(event), viewer, now);
      return { ...credit, booking: upcomingBookingOf(schedule) };
    })
  );

  // The next published Talent after this one; after the last, the first; none
  // when this one is the only Talent on the list.
  const talents = list.data;
  const index = talents.findIndex((t) => t.id === talent.id);
  const following = talents.length > 1 ? talents[index === -1 ? 0 : (index + 1) % talents.length] : undefined;
  const next =
    following && following.id !== talent.id
      ? {
          id: following.id,
          firstName: following.firstName,
          lastName: following.lastName,
          roleFr: following.roleFr,
          roleEn: following.roleEn,
          city: following.city,
          portraitUrl: following.profileMedia?.type === 'image' ? following.profileMedia.url : null,
        }
      : null;

  return {
    talent,
    credits,
    next,
    heroPage: true,
    flushFooter: next !== null,
  };
};

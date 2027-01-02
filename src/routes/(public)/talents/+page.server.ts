import { getAllTalents } from '#lib/server/services/talents.ts';
import { getTalentCredits } from '#lib/server/services/talent-credits.ts';
import { getAllTalentCategories } from '#lib/server/services/talent-categories.ts';
import { MOCK_TALENTS, MOCK_TALENT_CATEGORIES, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { logger } from '#lib/server/logger.ts';
import type { PageServerLoad } from './$types';
import type { TalentWithMedia } from '#lib/types/talents.ts';
import type { TalentCredit } from '#lib/utils/talent-credits.ts';

export const load: PageServerLoad = async () => {
    if (USE_MOCK_DATA) {
        logger.info('📦 Using mock data for talents');
        return {
            talents: MOCK_TALENTS as unknown as TalentWithMedia[],
            categories: MOCK_TALENT_CATEGORIES.filter((category) => category.published),
            credits: {} as Record<string, TalentCredit[]>,
        };
    }

    const [result, credits, categories] = await Promise.all([
        getAllTalents({ publishedOnly: true, page: 1, limit: 200 }),
        getTalentCredits(),
        // The published categories, in the order the Admin gave them: the
        // page's trades follow it.
        getAllTalentCategories({ publishedOnly: true }),
    ]);

    return {
        talents: result.data as TalentWithMedia[],
        categories,
        credits,
    };
};

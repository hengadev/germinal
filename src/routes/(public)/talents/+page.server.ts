import { getAllTalents } from '#lib/server/services/talents.ts';
import { getTalentCredits } from '#lib/server/services/talent-credits.ts';
import { MOCK_TALENTS, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { logger } from '#lib/server/logger.ts';
import type { PageServerLoad } from './$types';
import type { TalentWithMedia } from '#lib/types/talents.ts';
import type { TalentCredit } from '#lib/utils/talent-credits.ts';

export const load: PageServerLoad = async () => {
    if (USE_MOCK_DATA) {
        logger.info('📦 Using mock data for talents');
        return {
            talents: MOCK_TALENTS as unknown as TalentWithMedia[],
            credits: {} as Record<string, TalentCredit[]>,
        };
    }

    const [result, credits] = await Promise.all([
        getAllTalents({ publishedOnly: true, page: 1, limit: 200 }),
        getTalentCredits(),
    ]);

    return {
        talents: result.data as TalentWithMedia[],
        credits,
    };
};

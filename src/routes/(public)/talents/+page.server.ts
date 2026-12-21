import { getAllTalents } from '#lib/server/services/talents.ts';
import { logger } from '#lib/server/logger.ts';
import { MOCK_TALENTS, MOCK_TALENT_CATEGORIES, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { calculatePagination } from '#lib/utils/pagination.ts';
import type { PageServerLoad } from './$types';
import type { TalentWithMedia } from '#lib/types/talents.ts';

const INITIAL_PAGE_SIZE = 6;

export const load: PageServerLoad = async () => {
    // Load categories
    let categories;
    if (USE_MOCK_DATA) {
        categories = MOCK_TALENT_CATEGORIES.filter(c => c.published);
    } else {
        const { getAllTalentCategories } = await import('#lib/server/services/talent-categories.ts');
        categories = await getAllTalentCategories({ publishedOnly: true });
    }

    // Use mock data if enabled (no database required!)
    if (USE_MOCK_DATA) {
        logger.info('📦 Using mock data for talents');
        const totalTalents = MOCK_TALENTS.length;
        const initialTalents = MOCK_TALENTS.slice(0, INITIAL_PAGE_SIZE) as unknown as TalentWithMedia[];
        const pagination = calculatePagination(1, INITIAL_PAGE_SIZE, totalTalents);

        return {
            talents: initialTalents,
            pagination,
            categories,
        };
    }

    const result = await getAllTalents({ publishedOnly: true, page: 1, limit: INITIAL_PAGE_SIZE });

    return {
        talents: result.data as TalentWithMedia[],
        pagination: result.pagination,
        categories,
    };
};

import { requireAdmin } from '#lib/server/auth-guards.ts';
import { getAnalytics } from '#lib/server/services/analytics.ts';
import { parseDateRange } from '#lib/utils/analytics.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	requireAdmin(locals);
	return getAnalytics(parseDateRange(url.searchParams.get('range')));
};

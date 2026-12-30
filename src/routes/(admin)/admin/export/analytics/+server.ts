import { logger } from '#lib/server/logger.ts';
import { exportAnalyticsToCSV } from '#lib/server/services/export.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { parseDateRange } from '#lib/utils/analytics.ts';
import type { RequestHandler } from './$types';

/**
 * Export the figures of Analytiques to CSV, for the same ?range= as the page.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	requireAdmin(locals);
	const range = parseDateRange(url.searchParams.get('range'));
	try {
		const csv = await exportAnalyticsToCSV(range);

		return new Response(csv, {
			headers: {
				'Content-Type': 'text/csv; charset=utf-8',
				'Content-Disposition': `attachment; filename="analytiques-${range}-${Date.now()}.csv"`,
			},
		});
	} catch (error) {
		logger.error({ err: error }, 'Export analytics error');
		return new Response('L’opération n’a pas abouti. Réessayez.', { status: 500 });
	}
};

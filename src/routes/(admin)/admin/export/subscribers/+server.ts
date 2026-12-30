import { logger } from '#lib/server/logger.ts';
import { csvResponse } from '#lib/server/csv-response.ts';
import { subscribersFile } from '#lib/server/services/export.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { RequestHandler } from './$types';

/**
 * Export newsletter subscribers to CSV (issue 052): confirmed, subscribed
 * rows only.
 */
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);

	try {
		return await csvResponse(subscribersFile(), 'subscribers');
	} catch (error) {
		logger.error({ err: error }, 'Export subscribers error');
		return new Response('L’opération n’a pas abouti. Réessayez.', { status: 500 });
	}
};

import { logger } from '#lib/server/logger.ts';
import { csvResponse } from '#lib/server/csv-response.ts';
import { waitlistFile } from '#lib/server/services/export.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { RequestHandler } from './$types';

/**
 * Export waitlist to CSV
 */
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);

	try {
		return await csvResponse(waitlistFile(), 'waitlist');
	} catch (error) {
		logger.error({ err: error }, 'Export waitlist error');
		return new Response('L’opération n’a pas abouti. Réessayez.', { status: 500 });
	}
};

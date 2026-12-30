import { logger } from '#lib/server/logger.ts';
import { csvResponse } from '#lib/server/csv-response.ts';
import { paymentsFile } from '#lib/server/services/export.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { RequestHandler } from './$types';

/**
 * Export payments to CSV
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	requireAdmin(locals);
	const status = url.searchParams.get('status');

	try {
		return await csvResponse(paymentsFile({ status: status || undefined }), 'payments');
	} catch (error) {
		logger.error({ err: error }, 'Export payments error');
		return new Response('L’opération n’a pas abouti. Réessayez.', { status: 500 });
	}
};

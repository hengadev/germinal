import { logger } from '#lib/server/logger.ts';
import { csvResponse } from '#lib/server/csv-response.ts';
import { reservationsFile } from '#lib/server/services/export.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { RequestHandler } from './$types';

/**
 * Export reservations to CSV
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	requireAdmin(locals);
	const status = url.searchParams.get('status');
	const sort = url.searchParams.get('sort') || undefined;
	const search = url.searchParams.get('search') || undefined;
	const seatingId = url.searchParams.get('seating') || undefined;
	if (seatingId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seatingId)) {
		return new Response('Séance invalide', { status: 400 });
	}

	try {
		return await csvResponse(reservationsFile({ status: status || undefined, search, seatingId, sort }), 'reservations');
	} catch (error) {
		logger.error({ err: error }, 'Export reservations error');
		return new Response('L’opération n’a pas abouti. Réessayez.', { status: 500 });
	}
};

import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { reservationsFile } from '#lib/server/services/export.ts';
import { csvResponse } from '#lib/server/csv-response.ts';

// GET /api/admin/export/reservations - Export reservations to CSV
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);

	try {
		return await csvResponse(reservationsFile(), 'reservations', { 'Cache-Control': 'no-cache' });
	} catch (err) {
		console.error('Failed to export reservations:', err);
		throw error(500, 'L’opération n’a pas abouti. Réessayez.');
	}
};

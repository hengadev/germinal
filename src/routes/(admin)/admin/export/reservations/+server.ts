import { text } from '@sveltejs/kit';
import { logger } from '#lib/server/logger.ts';
import { exportReservationsToCSV, exportPaymentsToCSV, exportWaitlistToCSV, exportAnalyticsToCSV } from '#lib/server/services/export.ts';
import { env } from '#lib/server/env.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { RequestHandler } from './$types';

/**
 * Export reservations to CSV
 */
export const GET: RequestHandler = async ({ url, locals }) => {
	requireAdmin(locals);
	const status = url.searchParams.get('status');
	const limit = parseInt(url.searchParams.get('limit') || '1000');
	const search = url.searchParams.get('search') || undefined;
	const seatingId = url.searchParams.get('seating') || undefined;
	if (seatingId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seatingId)) {
		return text('Séance invalide', { status: 400 });
	}

	try {
		const csv = await exportReservationsToCSV({
			limit,
			status: status || undefined,
			search,
			seatingId,
		});

		return new Response(csv, {
			headers: {
				'Content-Type': 'text/csv',
				'Content-Disposition': `attachment; filename="reservations-${Date.now()}.csv"`,
			},
		});
	} catch (error) {
		logger.error({ err: error }, 'Export reservations error');
		return text('Failed to export reservations', { status: 500 });
	}
};

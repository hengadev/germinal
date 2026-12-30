import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { env } from '#lib/server/env.ts';
import { isAppError } from '#lib/server/errors.ts';

// GET /api/admin/staff - Get all users with the staff role
export const GET: RequestHandler = async ({ locals }) => {
	requireAdmin(locals);

	if (env.USE_MOCK_DATA) {
		return Response.json([]);
	}

	try {
		const { getAllStaff } = await import('#lib/server/services/event-staff.ts');
		const staff = await getAllStaff();
		return Response.json(staff);
	} catch (error) {
		console.error('Failed to get staff list:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

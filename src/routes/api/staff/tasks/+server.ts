import type { RequestHandler } from './$types';
import { requireStaff } from '#lib/server/auth-guards.ts';
import { getTasksForUser } from '#lib/server/services/tasks.ts';

// GET /api/staff/tasks - Get all tasks for the authenticated staff user
export const GET: RequestHandler = async ({ locals }) => {
	requireStaff(locals);

	if (!locals.user) {
		return Response.json({ error: 'Reconnectez-vous pour continuer.' }, { status: 401 });
	}

	try {
		const tasks = await getTasksForUser(locals.user.id);
		return Response.json(tasks);
	} catch (error) {
		console.error('Failed to get tasks for user:', error);
		return Response.json({ error: 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

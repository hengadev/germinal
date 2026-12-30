import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { getTasksForEvent, getTaskSummary } from '#lib/server/services/tasks.ts';
import { isAppError } from '#lib/server/errors.ts';

// GET /api/admin/events/[id]/tasks - Get all tasks for an event
export const GET: RequestHandler = async ({ locals, params }) => {
	requireAdmin(locals);

	try {
		const tasks = await getTasksForEvent(params.id);
		const summary = await getTaskSummary(params.id);
		return Response.json({ tasks, summary });
	} catch (error) {
		console.error('Failed to get tasks for event:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

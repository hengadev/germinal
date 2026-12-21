import { json } from '@sveltejs/kit';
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
		return json({ tasks, summary });
	} catch (error) {
		console.error('Failed to get tasks for event:', error);
		return json({ error: isAppError(error) ? error.message : 'Failed to get tasks' }, { status: 500 });
	}
};

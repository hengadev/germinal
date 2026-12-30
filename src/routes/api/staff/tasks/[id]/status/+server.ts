import { z } from 'zod';
import type { RequestHandler } from './$types';
import { requireStaff } from '#lib/server/auth-guards.ts';
import { updateTaskStatus, getTasksForUser } from '#lib/server/services/tasks.ts';
import { getStaffEventAccess } from '#lib/server/services/staff-portal.ts';
import { eq } from 'drizzle-orm';
import { tasks, taskStatusEnum } from '#lib/server/db/schema.ts';

const updateTaskStatusSchema = z.object({
	status: z.enum(taskStatusEnum.enumValues),
});

// PATCH /api/staff/tasks/[id]/status - Update task status (only for tasks assigned to current user)
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	requireStaff(locals);

	if (!locals.user) {
		return Response.json({ error: 'Reconnectez-vous pour continuer.' }, { status: 401 });
	}

	// Validate before touching the database: only the Task status enum is accepted.
	const body = await request.json().catch(() => null);
	const parsed = updateTaskStatusSchema.safeParse(body);
	if (!parsed.success) {
		return Response.json(
			{ error: `Le statut doit être l’un de : ${taskStatusEnum.enumValues.join(', ')}` },
			{ status: 400 }
		);
	}
	const { status } = parsed.data;

	try {

		// Verify the task is assigned to this user
		const userTasks = await getTasksForUser(locals.user.id);
		const task = userTasks.find(t => t.id === params.id);

		if (!task) {
			return Response.json({ error: 'Cette tâche n’existe plus, ou elle ne vous est pas assignée. Rechargez la page.' }, { status: 404 });
		}

		// Same rule as the portal's Tâches tab: the Tasks permission at the Event.
		const access = await getStaffEventAccess(locals.user, task.event.id).catch(() => null);
		if (!access?.can('tasks')) {
			return Response.json({ error: 'Vous n’avez pas le droit de gérer les tâches de cet événement.' }, { status: 403 });
		}

		const updatedTask = await updateTaskStatus(params.id, status);
		return Response.json(updatedTask);
	} catch (error) {
		console.error('Failed to update task status:', error);
		return Response.json({ error: 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

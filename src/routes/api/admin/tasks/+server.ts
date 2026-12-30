import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { createTask } from '#lib/server/services/tasks.ts';
import { isAppError } from '#lib/server/errors.ts';

// POST /api/admin/tasks - Create a new task
export const POST: RequestHandler = async ({ locals, request }) => {
	requireAdmin(locals);

	try {
		const body = await request.json();
		const { eventId, assignedTo, title, description, dueDate, priority, notify } = body;

		if (!eventId || !title?.trim()) {
			const field = title?.trim() ? undefined : 'title';
			return Response.json({ error: 'Indiquez l’événement et le titre de la tâche.', field }, { status: 400 });
		}

		if (!locals.user) {
			return Response.json({ error: 'Reconnectez-vous pour continuer.' }, { status: 401 });
		}

		const task = await createTask(
			{
				eventId,
				assignedTo: assignedTo || null,
				createdBy: locals.user.id,
				title,
				description: description || null,
				dueDate: dueDate ? new Date(dueDate) : null,
				priority: priority || 'medium',
			},
			{ notify: notify !== false }
		);

		return Response.json(task, { status: 201 });
	} catch (error) {
		console.error('Failed to create task:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

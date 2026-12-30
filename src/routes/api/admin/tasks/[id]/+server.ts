import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { updateTask, deleteTask } from '#lib/server/services/tasks.ts';
import { isAppError } from '#lib/server/errors.ts';

// PUT /api/admin/tasks/[id] - Update a task
export const PUT: RequestHandler = async ({ locals, params, request }) => {
	requireAdmin(locals);

	try {
		const body = await request.json();
		const { title, description, dueDate, priority, status, assignedTo, notify } = body;

		const updateData: any = {};
		if (title !== undefined) updateData.title = title;
		if (description !== undefined) updateData.description = description;
		// No deadline stays none: a Date made from null is 1 January 1970.
		if (dueDate !== undefined) updateData.dueDate = dueDate ? new Date(dueDate) : null;
		if (priority !== undefined) updateData.priority = priority;
		if (status !== undefined) updateData.status = status;
		if (assignedTo !== undefined) updateData.assignedTo = assignedTo;

		const task = await updateTask(params.id, updateData, { notify: notify !== false });
		return Response.json(task);
	} catch (error) {
		console.error('Failed to update task:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

// DELETE /api/admin/tasks/[id] - Delete a task
export const DELETE: RequestHandler = async ({ locals, params }) => {
	requireAdmin(locals);

	try {
		await deleteTask(params.id);
		return Response.json({ success: true });
	} catch (error) {
		console.error('Failed to delete task:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

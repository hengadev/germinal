import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { getTaskGroupsForUser, undoUserTaskStatus, updateUserTaskStatus } from '#lib/server/services/staff-tasks.ts';
import { taskStatusEnum } from '#lib/server/db/schema.ts';
import { loginFor } from '#lib/server/login-return.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) throw redirect(302, loginFor(url));

	// « En retard » and « Aujourd’hui » are read at the server's hour, not the phone's.
	return { groups: await getTaskGroupsForUser(locals.user), readAt: new Date().toISOString() };
};

type Status = (typeof taskStatusEnum.enumValues)[number];

const isStatus = (value: unknown): value is Status =>
	(taskStatusEnum.enumValues as readonly unknown[]).includes(value);

export const actions: Actions = {
	updateTaskStatus: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const formData = await request.formData();
		const taskId = formData.get('taskId');
		const status = formData.get('status');
		if (typeof taskId !== 'string' || typeof status !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}
		if (!isStatus(status)) return fail(400, { error: 'Statut invalide.' });

		const result = await updateUserTaskStatus(locals.user, taskId, status);
		if (!result.ok) return fail(result.status, { error: result.error });
		return { success: true, undo: result.undo };
	},

	undoTaskStatus: async ({ request, locals }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const formData = await request.formData();
		const taskId = formData.get('taskId');
		const status = formData.get('status');
		const stamp = formData.get('stamp');
		if (typeof taskId !== 'string' || typeof stamp !== 'string' || Number.isNaN(Date.parse(stamp))) {
			return fail(400, { error: 'Requête invalide.' });
		}
		if (!isStatus(status)) return fail(400, { error: 'Statut invalide.' });

		const result = await undoUserTaskStatus(locals.user, { taskId, status, stamp });
		if (!result.ok) return fail(result.status, { error: result.error });
		return { success: true };
	},
};

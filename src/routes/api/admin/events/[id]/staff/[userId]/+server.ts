import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { removeStaff } from '#lib/server/services/event-staff.ts';
import { isAppError } from '#lib/server/errors.ts';

// DELETE /api/admin/events/[id]/staff/[userId] - Remove a staff member from an event
export const DELETE: RequestHandler = async ({ locals, params }) => {
	requireAdmin(locals);

	try {
		await removeStaff(params.id, params.userId);
		return json({ success: true });
	} catch (error) {
		console.error('Failed to remove staff:', error);
		return json({ error: isAppError(error) ? error.message : 'Failed to remove staff' }, { status: 500 });
	}
};

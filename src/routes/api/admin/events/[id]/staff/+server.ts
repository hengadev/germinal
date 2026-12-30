import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import {
	getStaffForEvent,
	assignStaff,
	changeAssignmentRole,
	adjustAssignmentPermissions,
	getAllStaff,
	StaffAssignmentError,
} from '#lib/server/services/event-staff.ts';
import { isAppError } from '#lib/server/errors.ts';
import { isStaffPermission } from '#lib/staff/permissions.ts';

// GET /api/admin/events/[id]/staff - Get all staff assigned to an event
export const GET: RequestHandler = async ({ locals, params }) => {
	requireAdmin(locals);

	try {
		const staff = await getStaffForEvent(params.id);
		return Response.json(staff);
	} catch (error) {
		console.error('Failed to get staff for event:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

// POST /api/admin/events/[id]/staff - Assign a staff member to an event with a Staff Role
export const POST: RequestHandler = async ({ locals, params, request }) => {
	requireAdmin(locals);

	try {
		const body = await request.json();
		const { userId, staffRoleId, notify } = body;

		if (!userId) {
			return Response.json({ error: 'Choisissez un membre de l’équipe.' }, { status: 400 });
		}
		if (!staffRoleId) {
			return Response.json({ error: 'Choisissez un rôle.' }, { status: 400 });
		}

		const staff = await assignStaff(params.id, userId, staffRoleId, {
			notify: notify !== false,
			actorId: locals.user!.id,
		});
		return Response.json(staff, { status: 201 });
	} catch (error) {
		if (error instanceof StaffAssignmentError) {
			const status = error.code === 'ALREADY_ASSIGNED' ? 409
				: error.code === 'NOT_FOUND' ? 404
				: error.code === 'ROLE_NOT_ASSIGNABLE' ? 409
				: 400;
			return Response.json({ error: error.message }, { status });
		}
		console.error('Failed to assign staff:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

// PATCH /api/admin/events/[id]/staff - Change a staff member's Staff Role on an
// event ({ userId, staffRoleId }), or adjust an Assignment's permissions
// ({ userId, permissions }) — the exact ticked set, effective before the
// dependency closure (issue 014).
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
	requireAdmin(locals);

	try {
		const body = await request.json();
		const { userId, staffRoleId, permissions } = body;

		if (!userId) {
			return Response.json({ error: 'Choisissez un membre de l’équipe.' }, { status: 400 });
		}

		if (Array.isArray(permissions)) {
			if (!permissions.every(isStaffPermission)) {
				return Response.json({ error: 'Ce droit n’existe pas.' }, { status: 400 });
			}
			await adjustAssignmentPermissions(params.id, userId, permissions, { actorId: locals.user!.id });
			return Response.json({ success: true });
		}

		if (!staffRoleId) {
			return Response.json({ error: 'Choisissez un rôle.' }, { status: 400 });
		}

		await changeAssignmentRole(params.id, userId, staffRoleId, { actorId: locals.user!.id });
		return Response.json({ success: true });
	} catch (error) {
		if (error instanceof StaffAssignmentError) {
			const status = error.code === 'NOT_FOUND' ? 404
				: error.code === 'ROLE_NOT_ASSIGNABLE' ? 409
				: error.code === 'INVALID_PERMISSION' ? 400
				: 400;
			return Response.json({ error: error.message }, { status });
		}
		console.error('Failed to change staff role:', error);
		return Response.json({ error: isAppError(error) ? error.message : 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
	}
};

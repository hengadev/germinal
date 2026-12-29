import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { logger } from '#lib/server/logger.ts';
import { env } from '#lib/server/env.ts';
import { isTwilioEnabled } from '#lib/server/services/sms.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);

	// The Talents have their own page: what was kept of this tab still leads to them.
	if (['tab', 'onglet'].some((name) => url.searchParams.get(name) === 'talents')) {
		const search = new URLSearchParams(url.searchParams);
		search.delete('tab');
		if (search.get('onglet') === 'talents') search.delete('onglet');
		redirect(307, `/admin/talents${search.size ? `?${search}` : ''}`);
	}

	// Non-null: requireAdmin throws above if locals.user is missing.
	const currentUserId = locals.user!.id;

	if (env.USE_MOCK_DATA) {
		return { currentUserId, textMessages: isTwilioEnabled(), staffRoles: [] };
	}

	const { listStaffRoles } = await import('#lib/server/services/staff-roles.ts');
	// Without its roles, the page still has the accounts.
	const staffRoles = await listStaffRoles().catch((err) => {
		logger.error({ err }, 'Staff roles could not be read');
		return null;
	});

	return { currentUserId, textMessages: isTwilioEnabled(), staffRoles };
};

function rolePermissionsOf(formData: FormData): string[] {
	return formData.getAll('permissions').filter((v): v is string => typeof v === 'string');
}

/** The only field of a role that a refusal can be about. */
const roleField = (code: string) => (code === 'INVALID_NAME' || code === 'NAME_TAKEN' ? 'name' : undefined);

export const actions: Actions = {
	createStaffRole: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const name = formData.get('name');

		if (!name || typeof name !== 'string' || !name.trim()) {
			return fail(400, { error: 'Le nom du rôle est requis', field: 'name' });
		}

		const { createStaffRole, StaffRoleError } = await import('#lib/server/services/staff-roles.ts');
		try {
			const role = await createStaffRole(
				{ name, permissions: rolePermissionsOf(formData) },
				locals.user!.id
			);
			return { success: `Rôle « ${role.name} » créé` };
		} catch (error) {
			if (error instanceof StaffRoleError) {
				return fail(400, { error: error.message, field: roleField(error.code) });
			}
			logger.error({ err: error }, 'Error creating staff role');
			return fail(500, { error: 'Impossible de créer le rôle' });
		}
	},

	updateStaffRole: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');
		const name = formData.get('name');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant du rôle est requis" });
		if (!name || typeof name !== 'string' || !name.trim()) {
			return fail(400, { error: 'Le nom du rôle est requis', field: 'name' });
		}

		const { updateStaffRole, StaffRoleError } = await import('#lib/server/services/staff-roles.ts');
		try {
			const role = await updateStaffRole(
				id,
				{ name, permissions: rolePermissionsOf(formData) },
				locals.user!.id
			);
			return { success: `Rôle « ${role.name} » mis à jour` };
		} catch (error) {
			if (error instanceof StaffRoleError) {
				return fail(400, { error: error.message, field: roleField(error.code) });
			}
			logger.error({ err: error }, 'Error updating staff role');
			return fail(500, { error: 'Impossible de mettre à jour le rôle' });
		}
	},

	archiveStaffRole: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant du rôle est requis" });

		const { setStaffRoleArchived, StaffRoleError } = await import('#lib/server/services/staff-roles.ts');
		try {
			const role = await setStaffRoleArchived(id, true, locals.user!.id);
			return { success: `Rôle « ${role.name} » archivé` };
		} catch (error) {
			if (error instanceof StaffRoleError) {
				return fail(400, { error: error.message });
			}
			logger.error({ err: error }, 'Error archiving staff role');
			return fail(500, { error: "Impossible d'archiver le rôle" });
		}
	},

	restoreStaffRole: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant du rôle est requis" });

		const { setStaffRoleArchived, StaffRoleError } = await import('#lib/server/services/staff-roles.ts');
		try {
			const role = await setStaffRoleArchived(id, false, locals.user!.id);
			return { success: `Rôle « ${role.name} » restauré` };
		} catch (error) {
			if (error instanceof StaffRoleError) {
				return fail(400, { error: error.message });
			}
			logger.error({ err: error }, 'Error restoring staff role');
			return fail(500, { error: 'Impossible de restaurer le rôle' });
		}
	},

	deleteStaffRole: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant du rôle est requis" });

		const { deleteStaffRole, StaffRoleError } = await import('#lib/server/services/staff-roles.ts');
		try {
			await deleteStaffRole(id, locals.user!.id);
			return { success: 'Rôle supprimé' };
		} catch (error) {
			if (error instanceof StaffRoleError) {
				return fail(400, { error: error.message });
			}
			logger.error({ err: error }, 'Error deleting staff role');
			return fail(500, { error: 'Impossible de supprimer le rôle' });
		}
	},
};

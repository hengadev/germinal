import { requireAdmin } from '#lib/server/auth-guards.ts';
import { changePassword } from '#lib/server/password-forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	return {
		user: locals.user
	};
};

export const actions: Actions = { default: changePassword };

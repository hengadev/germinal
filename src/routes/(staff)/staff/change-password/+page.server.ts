import { redirect } from '@sveltejs/kit';
import { loginFor } from '#lib/server/login-return.ts';
import { changePassword } from '#lib/server/password-forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	// Déjà protégé par le layout staff
	if (!locals.user) throw redirect(302, loginFor(url));
	return { user: locals.user };
};

export const actions: Actions = { default: changePassword };

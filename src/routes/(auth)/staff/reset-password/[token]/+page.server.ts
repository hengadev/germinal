import { getStaffUrl } from '#lib/server/hostname.ts';
import { choosePassword, linkWorks } from '#lib/server/password-forms.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, locals }) => ({
	valid: await linkWorks(params.token),
	// This page opens on every address of Germinal, the login only on those of the apps.
	loginUrl: `${getStaffUrl(url.hostname)}/login`,
	csrfToken: locals.csrfToken,
});

export const actions: Actions = { default: choosePassword };

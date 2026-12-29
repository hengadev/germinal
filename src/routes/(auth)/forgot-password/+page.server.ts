import { error } from '@sveltejs/kit';
import { askForLink } from '#lib/server/password-forms.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** Like the login page it is opened from, only on the addresses of the two apps. */
function onlyOnTheApps({ isAdminDomain, isStaffDomain }: RequestEvent['locals']) {
	if (!isAdminDomain && !isStaffDomain) error(404, 'Not Found');
}

export const load: PageServerLoad = ({ locals }) => {
	onlyOnTheApps(locals);
	return { csrfToken: locals.csrfToken };
};

export const actions: Actions = {
	default: (event) => {
		onlyOnTheApps(event.locals);
		return askForLink(event);
	},
};

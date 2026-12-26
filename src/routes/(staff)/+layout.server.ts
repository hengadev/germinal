import { redirect, error } from '@sveltejs/kit';
import { headerActionTargetsFor, scanTargetsFor } from '#lib/server/services/staff-portal.ts';
import { launchScreenFor } from '#lib/server/launch-screen.ts';
import { loginFor } from '#lib/server/login-return.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, isDataRequest, url }) => {
	// Staff routes only accessible from staff subdomain
	if (!locals.isStaffDomain) {
		throw error(404, 'Not Found');
	}

	// Block unauthenticated users
	if (!locals.user) {
		throw redirect(302, loginFor(url));
	}

	// Block non-staff/non-admin users (both can access staff routes)
	if (locals.user.role !== 'staff' && locals.user.role !== 'admin') {
		throw redirect(302, '/login');
	}

	// The floating Scan button (issue 034): the Events whose Day is under
	// way and where the user may scan.
	const scanTargets = await scanTargetsFor(locals.user);
	// The header's shortcuts: the Events each one can start on.
	const headerActions = await headerActionTargetsFor(locals.user);
	// The logo, then a fade, when the app opens (not during a Day).
	const launchScreen = await launchScreenFor('staff', locals.user, isDataRequest);

	// Pass user to staff pages
	return {
		user: locals.user,
		csrfToken: locals.csrfToken,
		scanTargets,
		headerActions,
		launchScreen
	};
};

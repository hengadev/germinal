import { redirect } from '@sveltejs/kit';
import { getAdminUrl, getStaffUrl } from '#lib/server/hostname.ts';
import { doorDaysFor, headerActionTargetsFor, scanTargetsFor } from '#lib/server/services/staff-portal.ts';
import { launchScreenFor } from '#lib/server/launch-screen.ts';
import { loginFor } from '#lib/server/login-return.ts';
import { markSignedIn } from '#lib/server/signed-in-mark.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, isDataRequest, setHeaders, url, cookies }) => {
	// The Staff app answers on its own address only: take there whoever comes by
	// another one, as the links of older emails and texts do.
	if (!locals.isStaffDomain) {
		const staffApp = getStaffUrl(url.hostname);
		throw redirect(302, staffApp + url.pathname + url.search, { external: [staffApp] });
	}

	// Block unauthenticated users
	if (!locals.user) {
		throw redirect(302, loginFor(url));
	}

	// Block non-staff/non-admin users (both can access staff routes)
	if (locals.user.role !== 'staff' && locals.user.role !== 'admin') {
		throw redirect(302, '/login');
	}

	// The page holds all that this person may see, the text of a diet included. The browser would
	// keep it, and show it to whoever presses Back once they have signed out.
	setHeaders({ 'cache-control': 'private, no-store' });

	// The floating Scan button (issue 034): the Events whose Day is under
	// way and where the user may scan.
	const scanTargets = await scanTargetsFor(locals.user);
	// What the phone may keep of the guests: any other copy is erased from it.
	const doorDays = await doorDaysFor(locals.user);
	// The header's shortcuts: the Events each one can start on.
	const headerActions = await headerActionTargetsFor(locals.user);
	// The logo, then a fade, when the app opens (not during a Day).
	const launchScreen = await launchScreenFor('staff', locals.user, isDataRequest);

	// Pass user to staff pages
	return {
		user: locals.user,
		csrfToken: locals.csrfToken,
		// « Espace Admin », for who may open the Admin app: the session is good at its address too.
		adminUrl: locals.user.role === 'admin' ? `${getAdminUrl(url.hostname)}/admin` : null,
		// Signed out, a page that the browser kept shows nothing.
		signedInMark: markSignedIn(cookies, url, locals.user.id),
		scanTargets,
		doorDays,
		headerActions,
		launchScreen
	};
};

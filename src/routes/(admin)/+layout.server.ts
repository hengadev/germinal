import { redirect, error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { getStaffUrl } from '#lib/server/hostname.ts';
import { redirectHome } from '#lib/server/auth-guards.ts';
import { loginFor } from '#lib/server/login-return.ts';
import { moneyAlertCounts } from '#lib/server/services/money-alerts.ts';
import { countNewDemandes } from '#lib/server/services/contact.ts';
import { launchScreenFor } from '#lib/server/launch-screen.ts';

export const load: LayoutServerLoad = async ({ locals, url, isDataRequest }) => {
	// SECURITY: Admin routes only accessible from admin subdomain
	if (!locals.isAdminDomain) {
		throw error(404, 'Not Found');
	}

	// Block unauthenticated users
	if (!locals.user) {
		throw redirect(302, loginFor(url));
	}

	// Send non-admin users to their own app
	if (locals.user.role !== 'admin') {
		redirectHome(locals.user.role, url);
	}

	// Pass user to admin pages
	return {
		user: locals.user,
		csrfToken: locals.csrfToken,
		staffPortalUrl: getStaffUrl(url.hostname) + '/staff',
		// Issue 042: open money alerts, for the « À traiter » badge. Best-effort:
		// a failure must not take the whole back office down.
		moneyAlertsTotal: await moneyAlertCounts()
			.then((counts) => counts.total)
			.catch(() => 0),
		// Issue 069: « nouvelle » demandes, for the Demandes badge. Best-effort.
		newDemandesCount: await countNewDemandes().catch(() => 0),
		// The logo, then a fade, when the app opens (not during a Day).
		launchScreen: await launchScreenFor('admin', locals.user, isDataRequest)
	};
};

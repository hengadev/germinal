import type { LayoutServerLoad } from './$types';
import { getStaffUrl } from '#lib/server/hostname.ts';
import { guardAdminApp } from '#lib/server/auth-guards.ts';
import { toHandleCounts } from '#lib/server/services/to-handle.ts';
import { countNewDemandes } from '#lib/server/services/contact.ts';
import { launchScreenFor } from '#lib/server/launch-screen.ts';
import { markSignedIn } from '#lib/server/signed-in-mark.ts';
import { getMaintenanceState } from '#lib/server/maintenance.ts';
import { mediaLimits } from '#lib/server/media-limits.ts';

export const load: LayoutServerLoad = async ({ locals, url, isDataRequest, cookies }) => {
	const user = guardAdminApp({ locals, url });
	// From the settings' cache: nothing more is asked of the database at each page.
	const maintenance = await getMaintenanceState();

	// Pass user to admin pages
	return {
		user,
		csrfToken: locals.csrfToken,
		// What a photo and a video may weigh: the server alone decides.
		mediaLimits: mediaLimits(),
		// Signed out, a page that the browser kept shows nothing.
		signedInMark: markSignedIn(cookies, url, user.id),
		staffPortalUrl: getStaffUrl(url.hostname) + '/staff',
		// Null while the public site is open.
		siteClosed: maintenance.effective ? { forced: maintenance.forcedByEnv } : null,
		// Money and emails that wait for an Admin, for the « À traiter » badge. Best-effort:
		// a failure must not take the whole back office down. The badge then says that nothing is
		// known: without one, there would seem to be nothing to deal with.
		moneyAlertsTotal: await toHandleCounts()
			.then((counts) => counts.total)
			.catch(() => null),
		// Issue 069: « nouvelle » demandes, for the Demandes badge. Best-effort.
		newDemandesCount: await countNewDemandes().catch(() => 0),
		// The logo, then a fade, when the app opens (not during a Day).
		launchScreen: await launchScreenFor('admin', user, isDataRequest)
	};
};

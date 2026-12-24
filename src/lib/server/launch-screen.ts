/**
 * The launch screen of the Admin and Staff apps (LaunchScreen.svelte): which
 * page gets one, and the app's name drawn under the logo.
 */
import { hasDayUnderWay, type StaffPortalUser } from '#lib/server/services/staff-portal.ts';
// « ADMIN » and « STAFF » in Gilda Display capitals, outlined like the logo so
// they need no web font. Drawn in the logo's own units (403.2 wide): size 21,
// tracked 0.32 em, centred on x = 201.6, baseline at y = 0. Made with
// text_d() of docs/brand/logo-explorations/src/gen.py:
// text_d(Font('gilda'), 'ADMIN', 21, 201.6, 0, track_em=0.32, align='center').
// They stay on the server and travel with the one page that shows them:
// imported by a component, they would weigh on every page of the site.
// startup-images.mjs draws the iPhone startup images from the same file.
import LABELS from './launch-labels.json';

export interface LaunchScreenData {
	/** The app's name under the logo, as an outline: the `d` of an SVG path. */
	label: string;
}

/**
 * The launch screen the page being answered opens with, or null. It comes
 * with the page the app opens on, never with a later navigation (a data
 * request), and not during a Day of one of the user's Events (an Admin: of
 * any Event): the app then opens straight onto the work. When the Days
 * cannot be read, none either.
 */
export async function launchScreenFor(
	app: 'admin' | 'staff',
	user: StaffPortalUser,
	isDataRequest: boolean
): Promise<LaunchScreenData | null> {
	if (isDataRequest) return null;
	if (await hasDayUnderWay(user).catch(() => true)) return null;
	return { label: LABELS[app] };
}

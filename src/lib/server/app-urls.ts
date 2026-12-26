import { env } from './env.ts';
import { getAdminUrl, getStaffUrl } from './hostname.ts';

/**
 * Links to the Staff app and to the Admin app from outside them: an email, a
 * text message. Each app answers on its own subdomain, not on the public
 * site's address, which is what PUBLIC_URL holds.
 */
export const staffLink = (path = '') => appLink(getStaffUrl, path);
export const adminLink = (path = '') => appLink(getAdminUrl, path);

function appLink(appUrl: (hostname: string) => string, path: string): string {
	const site = new URL(env.PUBLIC_URL);
	// Localhost serves the three sites on one address: appUrl is empty there.
	return (appUrl(site.hostname) || site.origin) + path;
}

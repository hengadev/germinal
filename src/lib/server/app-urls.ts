import { env } from './env.ts';
import { getStaffUrl } from './hostname.ts';

/**
 * A link to the Staff app from outside it: an email, a text message. The app
 * answers on its own subdomain, not on the public site's address, which is
 * what PUBLIC_URL holds.
 */
export function staffLink(path = ''): string {
	const site = new URL(env.PUBLIC_URL);
	// Localhost serves the three sites on one address: getStaffUrl is empty there.
	return (getStaffUrl(site.hostname) || site.origin) + path;
}

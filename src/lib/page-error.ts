/**
 * What the error pages (+error.svelte) work out from the status and the address alone:
 * the page's own data is what could not be loaded.
 */

/** What went wrong, as far as the person reading can do something about it. */
export type PageTrouble = 'missing' | 'refused' | 'signedOut' | 'offline' | 'broken';

export function pageTrouble(status: number, online: boolean): PageTrouble {
	if (status === 404) return 'missing';
	if (status === 403) return 'refused';
	if (status === 401) return 'signedOut';
	// A server that cannot be reached is a 500 for SvelteKit, like a page that crashed.
	return online ? 'broken' : 'offline';
}

export type BackOfficeApp = 'admin' | 'staff';

/** Hosts that serve the public site and both apps: there, the path tells them apart. */
const ALL_IN_ONE = /^(localhost|127\.0\.0\.1|germinal\.henga\.dev)/;

/**
 * The app an address belongs to, or null on the public site: there, a page never speaks
 * of the Admin, not even at /admin, which is closed. The domains themselves are listed on
 * the server (hostname.ts); each app's starts with its name.
 */
export function appAt({ hostname, pathname }: Pick<URL, 'hostname' | 'pathname'>): BackOfficeApp | null {
	if (ALL_IN_ONE.test(hostname)) {
		if (/^\/staff(\/|$)/.test(pathname)) return 'staff';
		return /^\/(admin|login)(\/|$)/.test(pathname) ? 'admin' : null;
	}
	const [, app] = /^(admin|staff)[.-]/.exec(hostname) ?? [];
	return (app as BackOfficeApp | undefined) ?? null;
}

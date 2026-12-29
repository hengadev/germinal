import { appAt } from '#lib/page-error.ts';

/**
 * The language of a page whose address settles it, whatever the browser prefers: the login, the
 * password links, Admin and Staff are in French, the maintenance page in English only. Null on
 * the public site, which follows the visitor. The server draws it in French and says so for
 * everyone, so that no cache gives one visitor the language of another.
 */
export function fixedLang(routeId: string | null, url: Pick<URL, 'hostname' | 'pathname'>): 'fr' | 'en' | null {
	if (routeId === '/maintenance') return 'en';
	// No page answers this address: it gets the error page of its app, if it is one's.
	if (!routeId) return appAt(url) ? 'fr' : null;
	return /^\/\((auth|admin|staff)\)\//.test(routeId) ? 'fr' : null;
}

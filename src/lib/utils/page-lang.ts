import { siteLocale } from '#lib/i18n/index.ts';
import { appAt } from '#lib/page-error.ts';

/**
 * The language of a page whose address settles it, whatever the browser prefers: the login, the
 * password links, Admin and Staff are in French. Null on the public site, which follows the
 * visitor. The server draws it in French and says so for everyone, so that no cache gives one
 * visitor the language of another.
 */
export function fixedLang(routeId: string | null, url: Pick<URL, 'hostname' | 'pathname'>): 'fr' | null {
	// No page answers this address: it gets the error page of its app, if it is one's.
	if (!routeId) return appAt(url) ? 'fr' : null;
	return /^\/\((auth|admin|staff)\)\//.test(routeId) ? 'fr' : null;
}

/** The language of the page of the visitors, by the rule of the public site, from the request. */
export function visitorLang(acceptLanguage: string | null): 'fr' | 'en' {
	return siteLocale(acceptLanguage?.split(',')[0].trim());
}

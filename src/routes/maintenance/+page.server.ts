import type { PageServerLoad } from './$types';
import { env } from '#lib/server/env.ts';
import { visitorLang } from '#lib/utils/page-lang.ts';

// Plain HTML: hooks.server.ts serves this page at whatever address was asked
// for, where the client router would look for that address's own route.
export const csr = false;

// Never cache the maintenance page: once maintenance ends, the next visit
// must reach the site. Browsers ignore cache-control meta tags, so the
// header is the only way to say it.
export const load: PageServerLoad = ({ setHeaders, locals, request }) => {
	setHeaders({ 'cache-control': 'no-store' });
	return {
		// Every page's data carries the CSRF token (App.PageData), which the
		// route groups' layouts give the pages outside this one.
		csrfToken: locals.csrfToken,
		lang: visitorLang(request.headers.get('accept-language')),
		contactEmail: env.CONTACT_EMAIL
	};
};

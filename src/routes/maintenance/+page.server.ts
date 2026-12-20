import type { PageServerLoad } from './$types';

// Never cache the maintenance page: once maintenance ends, the next visit
// must reach the site. Browsers ignore cache-control meta tags, so the
// header is the only way to say it.
export const load: PageServerLoad = ({ setHeaders, locals }) => {
	setHeaders({ 'cache-control': 'no-store' });
	// Every page's data carries the CSRF token (App.PageData), which the
	// route groups' layouts give the pages outside this one.
	return { csrfToken: locals.csrfToken };
};

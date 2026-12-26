/**
 * The way back to a page after signing in: the login page carries the page
 * that was asked for in its address (?retour=).
 */
import { isAdminDomain, isStaffDomain } from '#lib/server/hostname.ts';
import { listStaffEvents, type StaffPortalUser } from '#lib/server/services/staff-portal.ts';

/**
 * The login page, for a request that came without a session. `notSaved` when
 * that request was an action: the login page then says that nothing was recorded.
 */
export function loginFor(url: URL, { notSaved = false } = {}): string {
	// The name of a form's action (?/checkIn) is no part of the page it is on.
	const params = new URLSearchParams([...url.searchParams].filter(([name]) => !name.startsWith('/')));
	const page = params.size > 0 ? `${url.pathname}?${params}` : url.pathname;

	const query = new URLSearchParams();
	// Signing in already leads to the home page of each app.
	if (page !== '/admin' && page !== '/staff') query.set('retour', page);
	if (notSaved) query.set('a-refaire', '');
	// A slash may stay as it is in a query: the address is easier to read.
	return query.size > 0 ? `/login?${query.toString().replaceAll('%2F', '/')}` : '/login';
}

/**
 * The page to go back to, or null when there is none that this account can
 * open: on a shared phone, someone else may be signing in.
 */
export async function pageToReturnTo(url: URL, user: StaffPortalUser): Promise<string | null> {
	const asked = url.searchParams.get('retour');
	// Read as a browser would, so that no trick in the address leads to another site.
	const page = asked && URL.canParse(asked, url.origin) ? new URL(asked, url.origin) : null;
	if (page?.origin !== url.origin) return null;

	const isIn = (app: string) => page.pathname === app || page.pathname.startsWith(`${app}/`);
	if (isIn('/admin')) {
		if (user.role !== 'admin' || !isAdminDomain(url.hostname)) return null;
	} else if (isIn('/staff')) {
		if (!isStaffDomain(url.hostname)) return null;
		// An Event only opens for the people who work on it.
		const [, eventId] = /^\/staff\/events\/([^/]+)/.exec(page.pathname) ?? [];
		if (eventId && !(await listStaffEvents(user)).some(({ event }) => event.id === eventId)) return null;
	} else {
		return null;
	}
	return page.pathname + page.search;
}

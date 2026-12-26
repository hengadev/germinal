import { error, redirect } from '@sveltejs/kit';
import { getStaffUrl, isAdminDomain, isStaffDomain } from '#lib/server/hostname.ts';
import { loginFor } from '#lib/server/login-return.ts';
import { logger } from '#lib/server/logger.ts';

type Locals = App.Locals;

/**
 * Check if the current user has admin or staff role
 * @param locals - The SvelteKit locals object containing the user
 * @throws 403 error if user is not authenticated or not an admin/staff
 */
export function requireStaff(locals: Locals) {
	if (!locals.user) {
		logger.warn('Unauthorized access attempt to staff route');
		throw error(401, 'Authentication required');
	}

	if (locals.user.role !== 'staff' && locals.user.role !== 'admin') {
		logger.warn(`User ${locals.user.id} with role ${locals.user.role} attempted to access staff route`);
		throw error(403, 'Staff access required');
	}
}

/**
 * Check if the current user has admin role
 * @param locals - The SvelteKit locals object containing the user
 * @throws 403 error if user is not authenticated or not an admin
 */
export function requireAdmin(locals: Locals) {
	if (!locals.user) {
		logger.warn('Unauthorized access attempt to admin route');
		throw error(401, 'Authentication required');
	}

	if (locals.user.role !== 'admin') {
		logger.warn(`User ${locals.user.id} with role ${locals.user.role} attempted to access admin route`);
		throw error(403, 'Admin access required');
	}
}

/**
 * Check if the current user is authenticated
 * @param locals - The SvelteKit locals object containing the user
 * @throws 401 error if user is not authenticated
 */
export function requireAuth(locals: Locals) {
	if (!locals.user) {
		logger.warn('Unauthorized access attempt to protected route');
		throw error(401, 'Authentication required');
	}
}

/**
 * Where a signed-in person lands, seen from the address they are on: a path,
 * or a full address when their app is on the other one. Null for a deactivated
 * account, which opens neither app.
 */
export function homeOf(role: string, hostname: string): string | null {
	// /admin only exists on the admin address: on the staff one, an Admin gets the Staff app.
	if (role === 'admin' && isAdminDomain(hostname)) return '/admin';
	if (role === 'admin' || role === 'staff') {
		return isStaffDomain(hostname) ? '/staff' : `${getStaffUrl(hostname)}/staff`;
	}
	return null;
}

/** Sends a signed-in person to their app, or to the login page if their account opens none. */
export function redirectHome(role: string, { hostname }: URL): never {
	// SvelteKit 3 redirects to another origin only if it is given: the Staff app may be on one.
	redirect(302, homeOf(role, hostname) ?? '/login', { external: [getStaffUrl(hostname)] });
}

/**
 * Lets only an Admin into the Admin app, at its own address: the others are sent to the
 * login page or to their own app. For its layouts, and for the hook when only the data of
 * a page is asked for.
 */
export function guardAdminApp({ locals, url }: { locals: Locals; url: URL }) {
	if (!locals.isAdminDomain) error(404, 'Not Found');
	if (!locals.user) redirect(302, loginFor(url));
	if (locals.user.role !== 'admin') redirectHome(locals.user.role, url);
	return locals.user;
}

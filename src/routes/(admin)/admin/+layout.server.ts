import { redirect, error } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';
import { redirectHome } from '#lib/server/auth-guards.ts';
import { loginFor } from '#lib/server/login-return.ts';

export const load: LayoutServerLoad = async ({ locals, url }) => {
    // SECURITY: Admin routes only accessible from admin subdomain
    if (!locals.isAdminDomain) {
        throw error(404, 'Not Found');
    }

    // Block unauthenticated users
    if (!locals.user) {
        throw redirect(302, loginFor(url));
    }

    // Send non-admin users to their own app
    if (locals.user.role !== 'admin') {
        redirectHome(locals.user.role, url);
    }

    // Pass user to admin pages
    return {
        user: locals.user
    };
};

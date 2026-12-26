import type { LayoutServerLoad } from './$types';
import { guardAdminApp } from '#lib/server/auth-guards.ts';

export const load: LayoutServerLoad = async ({ locals, url }) => {
    // Pass user to admin pages
    return {
        user: guardAdminApp({ locals, url })
    };
};

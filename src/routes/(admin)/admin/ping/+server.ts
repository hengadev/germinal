import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';

/** Whether the Admin app answers, and still to an Admin: there is nothing to read. */
export const GET: RequestHandler = ({ locals }) => {
	requireAdmin(locals);
	return new Response(null, { status: 204 });
};

/**
 * How long this connection has still to wait before it may try to sign in, asked by the login
 * page while its button waits. The server's figure, not the clock of the computer: it counts no
 * attempt, and says nothing of any account.
 */
import { error, json } from '@sveltejs/kit';
import { loginWaitSeconds } from '#lib/server/rate-limit.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, getClientAddress }) => {
	// As the login page itself.
	if (!locals.isAdminDomain && !locals.isStaffDomain) error(404, 'Not Found');

	return json({ seconds: await loginWaitSeconds(getClientAddress()) }, { headers: { 'cache-control': 'no-store' } });
};

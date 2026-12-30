import { error, json } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { emailBody } from '#lib/server/services/sent-emails.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import type { RequestHandler } from './$types';

/** The whole of one email. It may open a Ticket: no browser keeps it. */
export const GET: RequestHandler = async ({ locals, params }) => {
	requireAdmin(locals);
	const email = isUuid(params.id) ? await emailBody(params.id) : null;
	if (!email) error(404, 'Cet email n’existe plus.');
	return json(email, { headers: { 'cache-control': 'no-store' } });
};

import { env } from '#lib/server/env.ts';
import { fail } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { correctEmail, sendEmail } from '#lib/server/failed-email-actions.ts';
import type { SentEmail } from '#lib/server/services/sent-emails.ts';
import type { PageServerLoad, Actions } from './$types';
import { EMAIL_KINDS, EMAIL_STATES, type EmailKind, type EmailState } from '#lib/utils/email-kinds.ts';
import { oneOf } from '#lib/utils/one-of.ts';
import { isUuid } from '#lib/utils/uuid.ts';

export const load: PageServerLoad = async ({ url, locals }) => {
	requireAdmin(locals);
	// A value written by hand in the address is not a filter.
	const filters = {
		status: oneOf(url.searchParams.get('status'), Object.keys(EMAIL_STATES) as EmailState[]),
		type: oneOf(url.searchParams.get('type'), Object.keys(EMAIL_KINDS) as EmailKind[])
	};
	if (env.USE_MOCK_DATA) return { emails: [] as SentEmail[], total: 0, filters };

	const { sentEmails } = await import('#lib/server/services/sent-emails.ts');
	return { ...(await sentEmails({ state: filters.status, kind: filters.type })), filters };
};

export const actions: Actions = {
	sendEmail,
	correctEmail,

	delete: async ({ request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) return { message: 'Email supprimé.' };

		const id = (await request.formData()).get('emailId');
		if (typeof id !== 'string' || !isUuid(id)) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });
		const { deleteEmail } = await import('#lib/server/services/sent-emails.ts');
		const outcome = await deleteEmail({ id, actorId: locals.user!.id });
		return outcome.ok ? { message: 'Email supprimé.' } : fail(409, { error: outcome.error });
	},

	deleteOld: async ({ locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) return { message: 'Aucun email à supprimer.' };

		const { deleteOldEmails } = await import('#lib/server/services/sent-emails.ts');
		const gone = await deleteOldEmails();
		return { message: gone === 0 ? 'Aucun email à supprimer.' : gone === 1 ? '1 email supprimé.' : `${gone} emails supprimés.` };
	}
};

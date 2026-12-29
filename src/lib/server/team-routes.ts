/**
 * The routes of the accounts of the team: the same for `/api/admin/team/staff` and
 * `/api/admin/team/admin`, which only differ by the list they are about. The rules are in
 * `services/team-accounts.ts`; here, who may ask, and what is answered.
 */
import type { RequestEvent } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { env } from '#lib/server/env.ts';
import { logger } from '#lib/server/logger.ts';
import {
	createAccount,
	deactivateAccount,
	editAccount,
	listAccounts,
	nameOfError,
	reactivateAccount,
	sendNewLink,
	TeamAccountError,
	type Done,
} from '#lib/server/services/team-accounts.ts';
import type { TeamList, TypedAccount } from '#lib/utils/team-account.ts';

const text = (form: FormData, name: string) => {
	const value = form.get(name);
	return typeof value === 'string' ? value : '';
};

/** Only these: a role, or anything else that is sent along, is not read. */
const typedAccount = (form: FormData): TypedAccount => ({
	firstName: text(form, 'firstName'),
	lastName: text(form, 'lastName'),
	email: text(form, 'email'),
	phone: text(form, 'phone'),
});

export function teamRoutes(list: TeamList) {
	/** Runs what an Admin asks for, and answers with what was done or why not. */
	const route =
		(change: (form: FormData, callerId: string) => Promise<Done>, status = 200) =>
		async ({ locals, request }: RequestEvent): Promise<Response> => {
			requireAdmin(locals);
			try {
				return Response.json(await change(await request.formData(), locals.user!.id), { status });
			} catch (error) {
				if (error instanceof TeamAccountError) {
					const { message, field, sleeping } = error;
					return Response.json({ error: message, field, sleeping }, { status: error.status });
				}
				logger.error({ reason: nameOfError(error), list }, 'A change to an account of the team failed');
				return Response.json({ error: 'L’opération n’a pas abouti. Réessayez.' }, { status: 500 });
			}
		};
	/** The account that a row is about: `staffId`, `adminId`. */
	const idOf = (form: FormData) => text(form, `${list}Id`);

	return {
		/** GET: the accounts, those that are deactivated too. */
		list: async ({ locals }: RequestEvent): Promise<Response> => {
			requireAdmin(locals);
			if (env.USE_MOCK_DATA) return Response.json([]);
			try {
				return Response.json(await listAccounts(list));
			} catch (error) {
				logger.error({ reason: nameOfError(error), list }, 'The accounts of the team could not be read');
				return Response.json({ error: 'Les comptes n’ont pas pu être chargés.' }, { status: 500 });
			}
		},
		/** POST: a new account, and its invitation. By text message for the Staff app only. */
		create: route((form, callerId) => createAccount(list, callerId, typedAccount(form), list === 'staff' && text(form, 'inviteMethod') === 'sms' ? 'sms' : 'email'), 201),
		/** PATCH: its name, its address, its phone. */
		edit: route((form, callerId) => editAccount(list, callerId, idOf(form), typedAccount(form))),
		deactivate: route((form, callerId) => deactivateAccount(list, callerId, idOf(form))),
		reactivate: route((form, callerId) => reactivateAccount(list, callerId, idOf(form))),
		sendLink: route((form, callerId) => sendNewLink(list, callerId, idOf(form))),
	};
}

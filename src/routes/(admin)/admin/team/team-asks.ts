/**
 * What Équipe > Staff and Équipe > Admin ask before they do it, and where they send it: the same
 * for both, whose routes are twins.
 */
import type { Asked } from '#lib/components/admin/Question.svelte';
import { LINK_LASTS } from '#lib/utils/password-links.ts';
import { eventsSentence, type SleepingAccount, type TeamAccount, type TeamList, type TypedAccount } from '#lib/utils/team-account.ts';

const APP = { staff: 'au portail staff', admin: 'au back-office admin' } as const satisfies Record<TeamList, string>;

export const routeOf = (list: TeamList, what = '') => `/api/admin/team/${list}${what}`;

/** What the routes read: the account it is about, then what is typed. */
export function formOf(list: TeamList, id: string | null, typed: Partial<TypedAccount> & { inviteMethod?: string } = {}): FormData {
	const body = new FormData();
	if (id) body.set(`${list}Id`, id);
	for (const [name, value] of Object.entries(typed)) body.set(name, value);
	return body;
}

const post = (list: TeamList, what: string, id: string): [string, RequestInit] => [
	routeOf(list, what),
	{ method: 'POST', body: formOf(list, id) },
];

export const linkName = ({ invitation }: Pick<TeamAccount, 'invitation'>) => (invitation ? 'Renvoyer l’invitation' : 'Réinitialiser le mot de passe');

/** « Renvoyer l’invitation », or « Réinitialiser le mot de passe » once the person has one. */
export function askLink(list: TeamList, account: TeamAccount, done: () => unknown): Asked {
	const { firstName, lastName, email, invitation } = account;
	const lasts = LINK_LASTS[invitation ? 'invitation' : 'password'].said;
	return {
		title: `${invitation ? 'Renvoyer l’invitation' : 'Envoyer un lien'} à ${firstName} ${lastName} ?`,
		text: invitation
			? `Un email partira à ${email}, avec un lien valable ${lasts} pour choisir un mot de passe. Il remplace les liens précédents.`
			: `Un email partira à ${email}, avec un lien valable ${lasts} pour choisir un nouveau mot de passe. Il remplace les liens précédents. Le mot de passe actuel reste valable d’ici là.`,
		confirm: 'Envoyer l’email',
		doing: 'Envoi…',
		says: { then: 'Réessayez\u00a0: seul le dernier email reçu comptera.' },
		plain: true,
		request: post(list, '/reset-password', account.id),
		saysWhy: true,
		done,
	};
}

export function askDeactivate(list: TeamList, account: TeamAccount, done: () => unknown): Asked {
	const { firstName, lastName, email } = account;
	return {
		title: `Désactiver ${firstName} ${lastName} ?`,
		text: [
			eventsSentence(firstName, account.eventsToCome),
			`${firstName} (${email}) n’aura plus accès ${APP[list]}.`,
			'Vous pourrez réactiver ce compte pendant un an.',
		]
			.filter(Boolean)
			.join(' '),
		confirm: 'Désactiver',
		doing: 'Enregistrement…',
		request: post(list, '/deactivate', account.id),
		done,
	};
}

/** Where a deactivated account comes back: as Admin only when it was one. */
export const listToComeBackTo = ({ formerRole }: Pick<TeamAccount, 'formerRole'>): TeamList => (formerRole === 'admin' ? 'admin' : 'staff');

export const reactivation = (account: SleepingAccount) => post(listToComeBackTo(account), '/reactivate', account.id);

/**
 * The button that brings an account back. It says the role when that is not plain: nobody knows
 * what the account was, or it is not that of the list where it is asked.
 */
export function reactivateName(account: Pick<TeamAccount, 'formerRole'>, list: TeamList): string {
	const role = listToComeBackTo(account);
	return account.formerRole && role === list ? 'Réactiver' : `Réactiver comme ${role}`;
}

/** The address of a new account belongs to a deactivated one. `text`: the question of the server. */
export const askReactivate = (list: TeamList, account: SleepingAccount, text: string, done: () => unknown): Asked => ({
	title: `Réactiver ${account.firstName} ${account.lastName} ?`,
	text,
	confirm: reactivateName(account, list),
	doing: 'Enregistrement…',
	plain: true,
	request: reactivation(account),
	done,
});

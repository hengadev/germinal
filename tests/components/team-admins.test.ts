import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminTab from '../../src/routes/(admin)/admin/team/AdminTab.svelte';
import StaffTab from '../../src/routes/(admin)/admin/team/StaffTab.svelte';
import type { TeamAccount } from '../../src/lib/utils/team-account.ts';
import { alertsShown } from './alerts.ts';
import { choose, menuItem, menuItems, menuName, openMenu } from './row-menu.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const account = (id: string, firstName: string, changes: Partial<TeamAccount> = {}): TeamAccount => ({
	id,
	firstName,
	lastName: 'Lambert',
	email: `${id}@example.com`,
	phone: null,
	role: 'admin',
	createdAt: '2026-12-21T10:00:00Z',
	invitation: null,
	deactivatedAt: null,
	formerRole: null,
	eventsToCome: [],
	...changes,
});
const asleep = (id: string, firstName: string, formerRole: string | null) =>
	account(id, firstName, { role: 'user', formerRole, deactivatedAt: '2026-12-25T11:00:00Z' });

const server = vi.fn<typeof fetch>();
/** What reached the server, the reading of the list aside. */
const sent = () =>
	server.mock.calls.filter(([, init]) => init?.method).map(([url, init]) => [`${init!.method} ${url}`, Object.fromEntries(init!.body as FormData)]);
const readings = () => server.mock.calls.filter(([, init]) => !init?.method).length;
let answer: () => Response;
let accounts: TeamAccount[];

// One line an account, the same on a phone and on a computer.
const LIST = /^(Administrateurs|Staff)$/;
const table = () => within(screen.getByRole('list', { name: LIST }));
const row = (name: string) => table().getByText(new RegExp(`^${name} Lambert`)).closest('li')!;
const menuOf = (name: string) => within(row(name)).getByRole('button', { name: menuName(`${name} Lambert`) });
const dialog = () => within(screen.getByRole('dialog'));
const press = (name: string | RegExp, where: { getByRole: typeof screen.getByRole } = screen) => fireEvent.click(where.getByRole('button', { name }));

beforeEach(() => {
	server.mockReset();
	server.mockImplementation(async (_url, init) => (init?.method ? answer() : Response.json(accounts)));
	vi.stubGlobal('fetch', server);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('Équipe, Admin', () => {
	beforeEach(async () => {
		answer = () => Response.json({ success: 'Invitation envoyée à noe@example.com' });
		accounts = [account('me', 'Demo'), account('noe', 'Noé', { invitation: 'expired' }), account('ines', 'Inès'), account('max', 'Max', { invitation: 'waiting' })];
		render(WithToasts, { component: AdminTab, currentUserId: 'me' });
		await screen.findByRole('list', { name: LIST });
	});

	it('says whose invitation waits or is too old, in words and next to the name, and nothing for the others', async () => {
		expect(row('Noé')).toHaveTextContent('Invitation expirée');
		expect(row('Max')).toHaveTextContent('Invitation en attente');
		expect(row('Inès')).not.toHaveTextContent('Invitation');
		for (const name of ['Noé', 'Max']) expect(within(row(name)).getByRole('button', { name: /^Renvoyer l’invitation : / })).toBeVisible();
		await openMenu(menuOf('Noé'));
		expect(menuItems().map((item) => item.textContent!.trim())).toEqual(['Modifier', 'Désactiver']);
	});

	it('says why one’s own account cannot be deactivated', async () => {
		await openMenu(menuOf('Demo'));
		expect(menuItem('Désactiver')).toHaveAttribute('aria-disabled', 'true');
		expect(menuItem('Désactiver')).toHaveAccessibleDescription('Vous ne pouvez pas désactiver votre propre compte');
		expect(menuItem('Modifier')).not.toHaveAttribute('aria-disabled');
	});

	it('asks first, then sends the invitation and says so, without reading the whole list again', async () => {
		await press(/^Renvoyer l’invitation/, within(row('Noé')));
		expect(screen.getByRole('dialog')).toHaveTextContent('Un email partira à noe@example.com, avec un lien valable 7 jours');
		expect(sent()).toEqual([]);

		await press('Envoyer l’email', dialog());
		await waitFor(() => expect(toastsShown()).toEqual(['Invitation envoyée à noe@example.com']));
		expect(sent()).toEqual([['POST /api/admin/team/admin/reset-password', { adminId: 'noe' }]]);
		expect(row('Noé')).toHaveTextContent('Invitation en attente');
		expect(readings()).toBe(1);
	});

	it('says that a link for a new password lasts 24 hours', async () => {
		await choose(menuOf('Inès'), 'Réinitialiser le mot de passe');
		expect(screen.getByRole('dialog')).toHaveTextContent('Un email partira à ines@example.com, avec un lien valable 24 heures');
	});

	it('keeps the window open when the link could not leave, and says why', async () => {
		answer = () => Response.json({ error: 'Le lien n’a pas pu être envoyé. Réessayez.' }, { status: 500 });
		await press(/^Renvoyer l’invitation/, within(row('Noé')));
		await press('Envoyer l’email', dialog());

		await waitFor(() => expect(dialog().getByRole('alert')).toHaveTextContent('Le lien n’a pas pu être envoyé. Réessayez.'));
		expect(toastsShown()).toEqual([]);
		expect(dialog().getByRole('button', { name: 'Envoyer l’email' })).toBeEnabled();
		expect(row('Noé')).toHaveTextContent('Invitation expirée');
	});

	it('does not say that a link left when nothing answered', async () => {
		answer = () => {
			throw new TypeError('Failed to fetch');
		};
		await press(/^Renvoyer l’invitation/, within(row('Noé')));
		await press('Envoyer l’email', dialog());
		await waitFor(() => expect(dialog().getByRole('alert')).toHaveTextContent(/^Pas de réponse du serveur\. Réessayez/));
		expect(toastsShown()).toEqual([]);
	});

	it('says why the last try failed, not what was missing before it, and keeps what is typed', async () => {
		answer = () => {
			throw new TypeError('Failed to fetch');
		};
		await press('Ajouter un compte admin');
		await press('Créer le compte');
		const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);
		expect(field(/^Prénom/)).toHaveAccessibleDescription('Le prénom est requis (1-100 caractères)');
		expect(sent()).toEqual([]);

		const fill = (label: RegExp, value: string) => fireEvent.input(field(label), { target: { value } });
		await fill(/^Prénom/, 'Zoé');
		expect(field(/^Prénom/)).not.toHaveAccessibleDescription(/requis/);
		await fill(/^Nom/, 'Martin');
		await fill(/^Adresse email/, 'zoe@example.com');
		await press('Créer le compte');
		await waitFor(() => expect(alertsShown()).toEqual(['Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.']));
		expect(field(/^Adresse email/)).toHaveValue('zoe@example.com');
	});

	it('keeps the window of a deactivation until it is done, and says why it is not', async () => {
		answer = () => Response.json({ message: 'Authentication required' }, { status: 401 });
		await choose(menuOf('Inès'), 'Désactiver');
		const asked = within(screen.getByRole('dialog', { name: 'Désactiver Inès Lambert ?' }));
		await press('Désactiver', asked);
		await waitFor(() => expect(asked.getByRole('alert')).toHaveTextContent(/^Votre session est terminée\..*Se connecter ↗$/));
		expect(readings()).toBe(1);
	});
});

describe('Équipe, Staff: what an account goes through', () => {
	const staff = (id: string, firstName: string, changes: Partial<TeamAccount> = {}) => account(id, firstName, { role: 'staff', ...changes });
	const onelsewhere = vi.fn();
	const folded = () => screen.queryByText(/^Comptes désactivés/)?.closest('details');

	async function open(...list: TeamAccount[]) {
		accounts = list;
		onelsewhere.mockReset();
		answer = () => Response.json({ success: 'C’est fait.' });
		render(WithToasts, { component: StaffTab, textMessages: false, onelsewhere });
		await waitFor(() => expect(screen.queryByText(/^Chargement/)).toBeNull());
	}

	it('names the role in French, not by its code', async () => {
		await open(staff('1', 'Nora'));
		expect(screen.queryByText('staff', { exact: true })).toBeNull();
		expect(screen.getAllByText('Staff').length).toBeGreaterThan(0);
	});

	it.each([
		[['Table d’hiver, ce soir'], 'Nora est dans l’équipe de Table d’hiver, ce soir. '],
		[['Table d’hiver, ce soir', 'Brunch, le 3 janvier'], 'Nora est dans l’équipe de Table d’hiver, ce soir, et de Brunch, le 3 janvier. '],
		[['A, ce soir', 'B, demain', 'C'], 'Nora est dans l’équipe de A, ce soir, de B, demain, et de C. '],
		[[], ''],
	])('the question before « Désactiver » names the Events to come: %j', async (eventsToCome, sentence) => {
		await open(staff('nora', 'Nora', { eventsToCome }));
		await choose(menuOf('Nora'), 'Désactiver');
		expect(screen.getByRole('dialog')).toHaveTextContent(
			`${sentence}Nora (nora@example.com) n’aura plus accès au portail Staff. Vous pourrez réactiver ce compte pendant un an.`
		);
	});

	it('the deactivated accounts are folded under the list, with the day, and are not in it', async () => {
		await open(staff('nora', 'Nora'), asleep('theo', 'Théo', 'staff'), asleep('omar', 'Omar', null));
		expect(folded()).not.toHaveAttribute('open');
		expect(folded()!.querySelector('summary')).toHaveTextContent('Comptes désactivés (2)');
		expect(table().getAllByRole('listitem')).toHaveLength(1);
		const [theo, omar] = folded()!.querySelectorAll('li');
		expect(theo).toHaveTextContent('Théo Lambert theo@example.com Désactivé le 25 décembre Réactiver');
		expect(omar.querySelector('button')).toHaveTextContent(/^Réactiver comme staff$/);
	});

	it('has no such list when nobody is deactivated', async () => {
		await open(staff('nora', 'Nora'));
		expect(folded()).toBeUndefined();
	});

	it('« Réactiver » brings the account back in the list, and offers a link', async () => {
		await open(asleep('theo', 'Théo', 'staff'));
		await fireEvent.click(folded()!.querySelector('summary')!);
		accounts = [staff('theo', 'Théo')];
		await fireEvent.click(folded()!.querySelector('button')!);

		await waitFor(() => expect(row('Théo')).toHaveTextContent('Compte réactivé'));
		expect(sent()).toEqual([['POST /api/admin/team/staff/reactivate', { staffId: 'theo' }]]);
		expect(folded()).toBeUndefined();
		await press(/^Renvoyer un lien : /, within(row('Théo')));
		expect(screen.getByRole('dialog')).toHaveTextContent('lien valable 24 heures');
		expect(onelsewhere).not.toHaveBeenCalled();
	});

	it('keeps the account folded when it was not reactivated, and says why', async () => {
		await open(asleep('theo', 'Théo', 'staff'));
		answer = () => Response.json({ error: 'Ce compte n’est plus dans cette liste.' }, { status: 404 });
		await fireEvent.click(folded()!.querySelector('button')!);
		await waitFor(() => expect(toastsShown()).toEqual(['Ce compte n’est plus dans cette liste.']));
		expect(folded()).toBeInTheDocument();
	});

	it('an address that belonged to an Admin: says that they come back as such, and tells the other tab', async () => {
		await open(staff('nora', 'Nora'));
		await press('Ajouter un membre du Staff');
		for (const [label, value] of [[/^Prénom/, 'Inès'], [/^Nom/, 'Lambert'], [/^Adresse email/, 'ines@example.com']] as const) {
			await fireEvent.input(screen.getByLabelText(label), { target: { value } });
		}
		const sleeping = { id: 'ines', firstName: 'Inès', lastName: 'Lambert', formerRole: 'admin' };
		answer = () => Response.json({ error: 'Le réactiver ?', field: 'email', sleeping }, { status: 409 });
		await press('Créer le compte');
		answer = () => Response.json({ success: 'C’est fait.' });
		await fireEvent.click(await screen.findByRole('button', { name: 'Réactiver comme admin' }));
		await waitFor(() => expect(onelsewhere).toHaveBeenCalledExactlyOnceWith('ines'));
		expect(sent().at(-1)).toEqual(['POST /api/admin/team/admin/reactivate', { adminId: 'ines' }]);
	});

	describe('« Modifier »', () => {
		const field = (label: RegExp) => dialog().getByLabelText<HTMLInputElement>(label);
		const edit = () => choose(menuOf('Nora'), 'Modifier');
		const type = (label: RegExp, value: string) => fireEvent.input(field(label), { target: { value } });

		it('starts from the account, saves it, and gives the keyboard back', async () => {
			await open(staff('nora', 'Nora', { phone: '06 12 34 56 78' }));
			await edit();
			expect([/^Prénom/, /^Nom/, /^Adresse/, /^Numéro/].map((label) => field(label).value)).toEqual(['Nora', 'Lambert', 'nora@example.com', '06 12 34 56 78']);
			await type(/^Nom/, 'Lind');
			await press('Enregistrer', dialog());
			await waitFor(() => expect(toastsShown()).toEqual(['C’est fait.']));
			expect(sent()).toEqual([
				['PATCH /api/admin/team/staff', { staffId: 'nora', firstName: 'Nora', lastName: 'Lind', email: 'nora@example.com', phone: '06 12 34 56 78' }],
			]);
			await waitFor(() => expect(menuOf('Nora')).toHaveFocus());
		});

		it('says a refusal under its field, and keeps what is typed, even when the window is closed by accident', async () => {
			await open(staff('nora', 'Nora'));
			answer = () => Response.json({ error: 'Un compte existe déjà avec cet email.', field: 'email' }, { status: 409 });
			await edit();
			await type(/^Adresse/, 'theo@example.com');
			await press('Enregistrer', dialog());
			await waitFor(() => expect(field(/^Adresse/)).toHaveAccessibleDescription('Un compte existe déjà avec cet email.'));
			expect(field(/^Adresse/)).toHaveValue('theo@example.com');

			await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
			await edit();
			expect(field(/^Adresse/)).toHaveValue('theo@example.com');
			await press('Annuler', dialog());
			await edit();
			expect(field(/^Adresse/)).toHaveValue('nora@example.com');
		});

		it.each([
			['waiting', 'l’invitation repart à la nouvelle'],
			[null, 'un email prévient l’ancienne et la nouvelle'],
		] as const)('says what a new address does (%s)', async (invitation, sentence) => {
			await open(staff('nora', 'Nora', { invitation }));
			await edit();
			expect(screen.getByRole('dialog')).toHaveTextContent(sentence);
		});
	});
});

describe.each([
	['Staff', StaffTab, { textMessages: false }, 'Le staff n’a pas pu être chargé.', 'Aucun membre du Staff'],
	['Admin', AdminTab, { currentUserId: 'me' }, 'Les comptes admin n’ont pas pu être chargés.', 'Aucun compte admin'],
])('Équipe, %s, when the list does not come', (_, component, props, sentence, nobody) => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('says so, not « Erreur 500 » nor that there is nobody, and « Réessayer » reads it', async () => {
		server.mockImplementation(async () => new Response('<h1>Bad Gateway</h1>', { status: 502 }));
		vi.stubGlobal('fetch', server);
		render(WithToasts, { component, ...props });
		expect(await screen.findByText(sentence)).toBeVisible();
		expect(screen.queryByText(/Erreur|JSON|^Aucun/)).toBeNull();

		server.mockImplementation(async () => Response.json([]));
		await fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
		expect(await screen.findByText(nobody)).toBeVisible();
	});
});

describe('the line of an account', () => {
	const longest = account('1', 'Marie-Antoinette-Joséphine', { phone: null, invitation: 'expired' });
	const lineOf = async (name: RegExp) => (await screen.findByText(name)).closest('li')!;
	beforeEach(() => {
		server.mockImplementation(async () => Response.json([longest, account('me', 'Demo')]));
		vi.stubGlobal('fetch', server);
	});
	afterEach(() => vi.unstubAllGlobals());

	it('says who, how to reach them, the role and the day, what the account waits for, and its actions in the ⋮', async () => {
		render(WithToasts, { component: StaffTab, textMessages: true });
		const line = await lineOf(/^Marie-Antoinette-Joséphine Lambert/);
		expect(line.textContent!.replace(/\s+/g, ' ')).toMatch(/Administrateur Créé le \d+ \S+ \d{4}/);
		expect(within(line).getByText(longest.email)).toBeInTheDocument();
		expect(within(line).getByText('Invitation expirée')).toBeInTheDocument();
		expect(within(line).getByRole('button', { name: /^Renvoyer l’invitation : / })).toBeInTheDocument();
		await openMenu(within(line).getByRole('button', { name: menuName('Marie-Antoinette-Joséphine Lambert') }));
		expect(menuItems().map((item) => item.textContent!.trim())).toEqual(['Modifier', 'Désactiver']);
	});

	it('says « (vous) » on one’s own, offers « Réinitialiser le mot de passe », and refuses to deactivate it', async () => {
		render(WithToasts, { component: AdminTab, currentUserId: 'me' });
		const mine = await lineOf(/^Demo Lambert/);
		expect(mine).toHaveTextContent('Demo Lambert (vous)');
		await openMenu(within(mine).getByRole('button', { name: menuName('Demo Lambert') }));
		expect(menuItem('Réinitialiser le mot de passe')).not.toHaveAttribute('aria-disabled');
		expect(menuItem('Désactiver')).toHaveAttribute('aria-disabled', 'true');
	});
});

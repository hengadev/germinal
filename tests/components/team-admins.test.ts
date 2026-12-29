import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminTab from '../../src/routes/(admin)/admin/team/AdminTab.svelte';
import StaffTab from '../../src/routes/(admin)/admin/team/StaffTab.svelte';
import { alertsShown } from './alerts.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const account = (id: string, firstName: string, passwordLink: string | null) => ({
	id,
	firstName,
	lastName: 'Lambert',
	email: `${id}@example.com`,
	phone: null,
	role: 'admin',
	createdAt: '2026-12-21T10:00:00Z',
	passwordLink,
});

const server = vi.fn<typeof fetch>();
/** What reached the server, the reading of the list aside. */
const sent = () => server.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url, init]) => [url, JSON.parse(String(init?.body))]);
let answer: () => Response;

const row = (name: string) => screen.getByText(new RegExp(`^${name} Lambert`)).closest('tr')!;
const dialog = () => screen.getByRole('dialog', { name: 'Envoyer un lien à Noé Lambert' });

describe('Équipe, Admin', () => {
	beforeEach(async () => {
		answer = () => Response.json({ success: 'Un email est parti à noe@example.com' });
		server.mockImplementation(async (_url, init) =>
			init?.method === 'POST' ? answer() : Response.json([account('me', 'Demo', null), account('noe', 'Noé', 'expired'), account('ines', 'Inès', null)]),
		);
		vi.stubGlobal('fetch', server);
		render(WithToasts, { component: AdminTab, currentUserId: 'me' });
		await screen.findByText(/^Noé Lambert/);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('says whose link is too old, in words and next to the name, and nothing for the others', () => {
		expect(row('Noé').cells[0]).toHaveTextContent('Mot de passe : lien expiré');
		expect(within(row('Noé').cells[0]).getByRole('button', { name: 'Envoyer un nouveau lien' })).toBeVisible();
		expect(row('Inès')).not.toHaveTextContent('Mot de passe');
	});

	it('can send a link to anyone who has forgotten a password, but not to oneself', () => {
		expect(within(row('Inès')).getByRole('button', { name: 'Envoyer un lien de mot de passe à Inès Lambert' })).toBeVisible();
		expect(within(row('Demo')).queryByRole('button')).toBeNull();
	});

	it('asks first, then sends the link and says so, without reading the whole list again', async () => {
		await fireEvent.click(screen.getByRole('button', { name: 'Envoyer un nouveau lien' }));
		expect(dialog()).toHaveTextContent('Un email partira à noe@example.com, avec un lien valable 24 heures');
		expect(sent()).toEqual([]);

		await fireEvent.click(within(dialog()).getByRole('button', { name: 'Envoyer le lien' }));
		await waitFor(() => expect(toastsShown()).toEqual(['Un email est parti à noe@example.com']));
		expect(sent()).toEqual([['/api/admin/team/admin/reset-password', { adminId: 'noe' }]]);
		expect(row('Noé')).toHaveTextContent('Mot de passe : lien envoyé');
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(server).toHaveBeenCalledTimes(2);
	});

	it('keeps the window open when the link could not leave, and says why', async () => {
		answer = () => Response.json({ error: 'Le lien n’a pas pu être envoyé. Réessayez.' }, { status: 500 });
		await fireEvent.click(screen.getByRole('button', { name: 'Envoyer un nouveau lien' }));
		await fireEvent.click(within(dialog()).getByRole('button', { name: 'Envoyer le lien' }));

		await waitFor(() => expect(within(dialog()).getByRole('alert')).toHaveTextContent('Le lien n’a pas pu être envoyé. Réessayez.'));
		expect(toastsShown()).toEqual([]);
		expect(within(dialog()).getByRole('button', { name: 'Envoyer le lien' })).toBeEnabled();
		expect(row('Noé')).toHaveTextContent('Mot de passe : lien expiré');
	});

	it('does not say that a link left when nothing answered', async () => {
		answer = () => {
			throw new TypeError('Failed to fetch');
		};
		await fireEvent.click(screen.getByRole('button', { name: 'Envoyer un nouveau lien' }));
		await fireEvent.click(within(dialog()).getByRole('button', { name: 'Envoyer le lien' }));
		await waitFor(() =>
			expect(within(dialog()).getByRole('alert')).toHaveTextContent('Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.')
		);
	});

	it('says why the last try failed, not what was missing before it', async () => {
		answer = () => {
			throw new TypeError('Failed to fetch');
		};
		await fireEvent.click(screen.getByRole('button', { name: /Nouvel|Ajouter|Créer un/ }));
		const create = () => fireEvent.click(screen.getByRole('button', { name: 'Créer le compte' }));
		await create();
		expect(alertsShown()).toEqual(['Le prénom est requis (1-100 caractères)']);

		const fill = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
		await fill(/^Prénom/, 'Zoé');
		await fill(/^Nom/, 'Martin');
		await fill(/^Adresse email/, 'zoe@example.com');
		await fill(/^Mot de passe/, 'a-long-password');
		await create();
		await waitFor(() => expect(alertsShown()).toEqual(['Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.']));
	});

	it('keeps the window of a deactivation until it is done, and says why it is not', async () => {
		answer = () => Response.json({ message: 'Authentication required' }, { status: 401 });
		await fireEvent.click(within(row('Inès')).getByTitle('Désactiver l\'administrateur'));
		const asked = within(screen.getByRole('dialog', { name: 'Désactiver le compte admin' }));
		await fireEvent.click(asked.getByRole('button', { name: 'Désactiver' }));
		await waitFor(() => expect(asked.getByRole('alert')).toHaveTextContent(/^Votre session est terminée\..*Se connecter ↗$/));
		expect(server).toHaveBeenCalledTimes(2);
	});
});

describe.each([
	['Staff', StaffTab, { textMessages: false }, 'Le staff n’a pas pu être chargé.', 'Aucun membre du staff'],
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

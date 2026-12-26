import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminTab from '../../src/routes/(admin)/admin/team/AdminTab.svelte';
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

		await waitFor(() => expect(toastsShown()).toEqual(['Le lien n’a pas pu être envoyé. Réessayez.']));
		expect(within(dialog()).getByRole('button', { name: 'Envoyer le lien' })).toBeEnabled();
		expect(row('Noé')).toHaveTextContent('Mot de passe : lien expiré');
	});
});

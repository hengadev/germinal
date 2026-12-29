import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TeamPage from '../../src/routes/(admin)/admin/team/+page.svelte';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import WithToasts from './WithToasts.svelte';
import { choose } from './row-menu.ts';
import { accept, refuse } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { alertsShown } from './alerts.ts';
import { toastsShown } from './toasts.ts';

const roles = [{ id: 'porte', name: 'Porte', permissions: ['guest_list'], archivedAt: null, assignmentCount: 0, peopleCount: 0 }];
const TAKEN = 'Un rôle nommé « Porte » existe déjà';

const button = (name: string) => screen.getByRole('button', { name });
const menu = () => screen.getByRole('button', { name: 'Actions pour Porte' });
const nameField = () => screen.getByLabelText('Nom') as HTMLInputElement;

async function createRole(name: string) {
	if (!screen.queryByLabelText('Nom')) await fireEvent.click(button('Nouveau rôle'));
	await fireEvent.input(nameField(), { target: { value: name } });
	await fireEvent.click(button('Créer'));
}

describe('Équipe, Rôles', () => {
	beforeEach(() => {
		render(WithToasts, { component: RolesTab, roles });
	});

	it('closes the form of a saved role, and says it once', async () => {
		accept('Rôle « Accueil » créé');
		await createRole('Accueil');

		await waitFor(() => expect(toastsShown()).toEqual(['Rôle « Accueil » créé']));
		expect(screen.queryByLabelText('Nom')).toBeNull();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('keeps the reason of a refusal in the form, with what was typed, until the next try', async () => {
		refuse(TAKEN);
		await createRole('Porte');

		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(TAKEN));
		expect(nameField().closest('form')).toContainElement(screen.getByRole('alert'));
		expect(nameField().value).toBe('Porte');
		expect(toastsShown()).toEqual([]);

		accept('Rôle « Accueil » créé');
		await createRole('Accueil');
		await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
	});

	it('opens the form again without the refusal of the last time', async () => {
		refuse(TAKEN);
		await createRole('Porte');
		await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());

		await fireEvent.click(button('Annuler'));
		await fireEvent.click(button('Nouveau rôle'));
		expect(nameField().value).toBe('');
		expect(alertsShown()).toEqual([]);
	});

	it('writes the refusal of a change in the form of that role only', async () => {
		refuse('Le nom du rôle est requis');
		await fireEvent.click(button('Nouveau rôle'));
		await choose(menu(), 'Modifier');
		await fireEvent.click(button('Enregistrer'));

		await waitFor(() => expect(alertsShown()).toEqual(['Le nom du rôle est requis']));
		expect(button('Enregistrer').closest('form')).toContainElement(screen.getByText('Le nom du rôle est requis'));
	});

	it('says in a toast why an archived role is refused, since no form is open', async () => {
		refuse('Rôle introuvable');
		await choose(menu(), 'Archiver');

		await waitFor(() => expect(toastsShown()).toEqual(['Rôle introuvable']));
	});
});

describe('Équipe, when the roles do not come', () => {
	const page = (staffRoles: typeof roles | null) => ({ talents: [], categories: [], currentUserId: 'me', textMessages: false, staffRoles });

	it('says so in place of an empty list, and « Réessayer » reads them', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
		const { rerender } = render(WithToasts, { component: TeamPage, data: page(null), form: null });
		await fireEvent.click(screen.getByRole('tab', { name: 'Rôles' }));
		expect(await screen.findByText('Les rôles n’ont pas pu être chargés.')).toBeVisible();
		expect(screen.queryByText(/^Aucun rôle/)).toBeNull();

		refreshAll.mockImplementationOnce(async () => rerender({ data: page(roles) }));
		await fireEvent.click(button('Réessayer'));
		expect(await screen.findByText('Porte')).toBeVisible();
		vi.unstubAllGlobals();
	});
});

describe('Équipe, Rôles on a phone', () => {
	const long = 'Responsable de l’accueil des invités du soir et du vestiaire';
	const used = { id: 'long', name: long, permissions: [], archivedAt: null, assignmentCount: 12345, peopleCount: 3 };
	beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: false })));
	afterEach(() => vi.unstubAllGlobals());
	const card = (name: string) => within(screen.getByRole('article', { name }));

	it('says the name, the permissions and the use on a card, with the actions written in full', () => {
		render(WithToasts, { component: RolesTab, roles: [used, roles[0]] });

		expect(screen.queryByRole('table')).toBeNull();
		expect(card(long).getAllByRole('term').map((term) => [term.textContent!.trim(), term.nextElementSibling!.textContent!.trim()])).toEqual([
			['Permissions', 'Aucune permission'],
			['Utilisation', 'Utilisé 12345 fois']
		]);
		expect(card(long).getAllByRole('button').map((b) => b.textContent!.trim())).toEqual(['Modifier', 'Archiver']);
		// Three: behind the ⋮.
		expect(card('Porte').getByRole('button')).toHaveAccessibleName('Actions pour Porte');
		// One form for « Archiver », not one in the table and one on the card.
		expect(document.querySelectorAll('form')).toHaveLength(1);
	});

	it('opens the form of a role once, under its card', async () => {
		render(WithToasts, { component: RolesTab, roles: [used] });
		await fireEvent.click(card(long).getByRole('button', { name: `Modifier le rôle ${long}` }));

		expect(screen.getAllByLabelText('Nom du rôle')).toHaveLength(1);
		expect(screen.getByLabelText('Nom du rôle')).toHaveValue(long);
	});
});

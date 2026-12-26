import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import WithToasts from './WithToasts.svelte';
import { accept, refuse } from './app-forms.ts';
import { toastsShown } from './toasts.ts';

const roles = [{ id: 'porte', name: 'Porte', permissions: ['guest_list'], archivedAt: null, assignmentCount: 0 }];
const TAKEN = 'Un rôle nommé « Porte » existe déjà';

const button = (name: string) => screen.getByRole('button', { name });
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
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('writes the refusal of a change in the form of that role only', async () => {
		refuse('Le nom du rôle est requis');
		await fireEvent.click(button('Nouveau rôle'));
		await fireEvent.click(button('Modifier le rôle'));
		await fireEvent.click(button('Enregistrer'));

		await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));
		expect(button('Enregistrer').closest('form')).toContainElement(screen.getByRole('alert'));
	});

	it('says in a toast why an archived role is refused, since no form is open', async () => {
		refuse('Rôle introuvable');
		await fireEvent.click(button('Archiver le rôle'));

		await waitFor(() => expect(toastsShown()).toEqual(['Rôle introuvable']));
	});
});

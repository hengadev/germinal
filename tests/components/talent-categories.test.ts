/** The windows of a category: three questions, and what was typed kept. */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it } from 'vitest';
import TalentCategoriesTab from '../../src/lib/components/admin/TalentCategoriesTab.svelte';
import { forgetKeptText } from '../../src/lib/utils/kept-text.svelte.ts';
import { menuItem, menuName, openMenu } from './row-menu.ts';
import WithToasts from './WithToasts.svelte';

const category = { id: 'c1', displayNameFr: 'Danse', displayNameEn: 'Dance', published: false };
const draw = (createDialogOpen: boolean) => render(WithToasts, { component: TalentCategoriesTab, categories: [category], createDialogOpen } as never);
const dialog = (name: string) => within(screen.getByRole('dialog', { name }));
const asked = (name: string) => [...screen.getByRole('dialog', { name }).querySelectorAll('label')].map((label) => label.textContent!.trim());

describe('« Nouvelle catégorie »', () => {
	it('asks for three things, with « Annuler » and « Créer la catégorie »', () => {
		draw(true);
		expect(asked('Nouvelle catégorie')).toEqual(['Nom', 'Nom en anglais', 'Afficher sur le site']);
		for (const name of ['Annuler', 'Créer la catégorie']) expect(dialog('Nouvelle catégorie').getByRole('button', { name })).toBeInTheDocument();
		forgetKeptText();
	});

	it('keeps what is typed when closed by accident, and forgets it at « Annuler »', async () => {
		draw(true);
		const name = () => dialog('Nouvelle catégorie').getByLabelText<HTMLInputElement>('Nom');
		await fireEvent.input(name(), { target: { value: 'Musique' } });
		await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		await tick();
		expect(document.querySelector<HTMLInputElement>('#newCategoryFr')).toHaveValue('Musique');
		await fireEvent.click(screen.getByText('Annuler'));
		await tick();
		expect(document.querySelector<HTMLInputElement>('#newCategoryFr')).toHaveValue('');
	});
});

describe('« Modifier »', () => {
	it('asks for the same three, as they are stored', async () => {
		draw(false);
		await openMenu(screen.getByRole('button', { name: menuName('Danse') }));
		await fireEvent.click(menuItem('Modifier'));
		await tick();
		expect(asked('Modifier la catégorie')).toEqual(['Nom', 'Nom en anglais', 'Afficher sur le site']);
		const fields = dialog('Modifier la catégorie');
		expect(fields.getByLabelText('Nom')).toHaveValue('Danse');
		expect(fields.getByLabelText('Nom en anglais')).toHaveValue('Dance');
		expect(fields.getByLabelText('Afficher sur le site')).not.toBeChecked();
		forgetKeptText();
	});
});

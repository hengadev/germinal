/** « Nouvelle Catégorie » of the talents: a drawer on a phone, a window on a computer. */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import TalentCategoriesTab from '../../src/lib/components/admin/TalentCategoriesTab.svelte';
import WithToasts from './WithToasts.svelte';

const props = (isMobile: boolean) => ({ component: TalentCategoriesTab, categories: [], isMobile, createDialogOpen: true });
const form = () => document.querySelector<HTMLFormElement>('form[action="?/createCategory"]')!;

describe('the form of a category', () => {
	it.each([
		['a phone', true],
		['a computer', false],
	])('every label leads to its field, on %s', (_, isMobile) => {
		render(WithToasts, props(isMobile));
		const labels = [...form().querySelectorAll('label')];
		expect(labels.length).toBeGreaterThan(8);
		for (const label of labels) expect(form(), label.textContent!).toContainElement(label.control as HTMLElement | null);
	});

	it('keeps what is typed when the tablet is turned', async () => {
		const { rerender } = render(WithToasts, props(true));
		await fireEvent.input(within(form()).getByLabelText('Nom d\'affichage'), { target: { value: 'Danse' } });
		await rerender(props(false));
		expect(within(form()).getByLabelText('Nom d\'affichage')).toHaveValue('Danse');
		await rerender(props(true));
		expect(within(form()).getByLabelText('Nom d\'affichage')).toHaveValue('Danse');
		expect(screen.getAllByText('Créer une Nouvelle Catégorie')).toHaveLength(1);
	});
});

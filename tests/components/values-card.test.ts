/** The card that stands for a row of a table: every name with its value, even an empty one. */
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, describe, expect, it } from 'vitest';
import ValuesCard from '../../src/lib/components/admin/ValuesCard.svelte';

afterEach(cleanup);

const LONG = 'Marie-Antoinette de La Rochefoucauld-Liancourt-Montmorency et ses invités du dîner';
const pairs = () => screen.getAllByRole('term').map((term) => [term.textContent, term.nextElementSibling?.textContent?.trim()]);

describe('a card of names and values', () => {
	it('says the longest name, an amount of five figures, and a line for what is missing', () => {
		render(ValuesCard, {
			title: LONG,
			values: [{ name: 'Total', value: '12 500,00 €', large: true }, { name: 'Téléphone', value: null }],
			folded: [{ name: 'Date', value: '' }],
		});
		expect(screen.getByRole('article', { name: LONG })).toBeInTheDocument();
		expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(LONG);
		expect(pairs()).toEqual([['Total', '12 500,00 €'], ['Téléphone', '—'], ['Date', '—']]);
		expect(screen.queryByRole('link')).toBeNull();
		expect(screen.getByText('Plus de détails').closest('details')).not.toHaveAttribute('open');
	});

	it('with an address, the name is the link; a badge and the actions are drawn', () => {
		const badge = createRawSnippet(() => ({ render: () => '<span>Payé</span>' }));
		const actions = createRawSnippet(() => ({ render: () => '<button>Ouvrir</button>' }));
		render(ValuesCard, { title: 'Alice', href: '/admin/reservations/1', values: [{ name: 'Paiement', value: badge }], actions });
		expect(screen.getByRole('link', { name: 'Alice' })).toHaveAttribute('href', '/admin/reservations/1');
		expect(pairs()).toEqual([['Paiement', 'Payé']]);
		expect(screen.getByRole('button', { name: 'Ouvrir' })).toBeInTheDocument();
		expect(screen.queryByText('Plus de détails')).toBeNull();
	});
});

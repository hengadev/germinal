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

	it('keeps what can be tapped above the link of the whole card', () => {
		const under = createRawSnippet(() => ({ render: () => '<a href="mailto:a@example.com">a@example.com</a>' }));
		const phone = createRawSnippet(() => ({ render: () => '<span><button>Appeler</button></span>' }));
		render(ValuesCard, { title: 'Alice', href: '/a', under, values: [{ name: 'Téléphone', value: phone }] });
		for (const block of [screen.getByRole('link', { name: 'a@example.com' }).parentElement!, screen.getByRole('button').closest('dd')!])
			expect(block).toHaveClass('[&_a]:relative', '[&_button]:relative');
	});

	it('makes no layer around the actions, where a window of theirs would be kept', () => {
		const actions = createRawSnippet(() => ({ render: () => '<button>Rendu</button>' }));
		render(ValuesCard, { title: 'Alice', href: '/a', actions });
		for (let at: Element | null = screen.getByRole('button'); at; at = at.parentElement)
			expect(at.getAttribute('class') ?? '').not.toMatch(/(^|[\s:])-?z-/);
	});

	it('takes the level asked for, under a title of the page', () => {
		render(ValuesCard, { title: 'Alice', level: 3 });
		expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Alice');
	});
});

/** The page of the Talents, its place in the menu, its two tabs and what leads to it. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { isRedirect } from '@sveltejs/kit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_NAV_GROUPS, isAdminNavActive } from '../../src/routes/(admin)/admin-nav';
import Talents from '../../src/routes/(admin)/admin/talents/+page.svelte';
import { load as team } from '../../src/routes/(admin)/admin/team/+page.server';
import { accept, received, update } from './app-forms.ts';
import { arriveAt, goto } from './app-navigation.ts';
import { choose, menuName } from './row-menu.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/server/env.ts', () => ({ env: { USE_MOCK_DATA: true } }));

const talent = (id: string, firstName: string) => ({ id, firstName, lastName: 'Blum', roleEn: 'Chef', bioEn: '', published: true });
const category = (id: string, displayNameFr: string, talentCount = 0) => ({ id, displayNameFr, displayNameEn: `${displayNameFr} en`, published: true, talentCount });
const categories = [category('c1', 'Arts', 3), category('c2', 'Cuisine'), category('c3', 'Danse')];

const draw = (address: string, data = { talents: [talent('t1', 'Anna'), talent('t2', 'Nora')], categories }) => {
	history.replaceState(null, '', address);
	return render(WithToasts, { component: Talents, data } as never);
};
const open = () => screen.getByRole('tab', { selected: true }).textContent?.trim();
/** The lines of the open tab: one list, the same on a phone and on a computer. */
const table = () => within(screen.getByRole('list', { name: /^(Talents|Catégories)$/ }));

beforeEach(() => {
	for (const asked of [goto, update]) asked.mockClear();
	received.length = 0;
	goto.mockImplementation(async (url) => history.replaceState(null, '', url));
	accept('Fait');
});
afterEach(() => {
	history.replaceState(null, '', '/');
	vi.unstubAllGlobals();
});

describe('the menu', () => {
	const items = ADMIN_NAV_GROUPS.flatMap((group) => group.items);

	it('has « Liste d’attente » under « Activité », after « Réservations »', () => {
		const labels = ADMIN_NAV_GROUPS.find((group) => group.label === 'Activité')!.items.map((item) => item.label);
		expect(labels.slice(1, 4)).toEqual(['Réservations', 'Liste d’attente', 'Clients']);
	});

	it('has « Talents » under « Activité »', () => {
		expect(ADMIN_NAV_GROUPS.find((group) => group.label === 'Activité')?.items.map((item) => item.label)).toContain('Talents');
	});

	it.each(['/admin/talents', '/admin/talents/new', '/admin/talents/t1'])('lights it alone on %s', (path) => {
		expect(items.filter((item) => isAdminNavActive(item.href, path)).map((item) => item.label)).toEqual(['Talents']);
	});
});

describe('the old address of the tab', () => {
	const ask = async (address: string) => {
		try {
			await team({ locals: { user: { id: 'a1', role: 'admin' } }, url: new URL(address, 'http://admin.localhost') } as never);
		} catch (thrown) {
			if (isRedirect(thrown)) return thrown.location;
			throw thrown;
		}
		return null;
	};

	it.each([
		['/admin/team?tab=talents', '/admin/talents'],
		['/admin/team?onglet=talents', '/admin/talents'],
		['/admin/team?onglet=talents&q=nora', '/admin/talents?q=nora'],
		['/admin/team', null],
		['/admin/team?onglet=roles', null],
	])('%s leads to %s', async (from, to) => {
		expect(await ask(from)).toBe(to);
	});
});

describe('the tabs', () => {
	it.each([
		['/admin/talents', 'Talents'],
		['/admin/talents?onglet=categories', 'Catégories'],
		['/admin/talents?onglet=xyz', 'Talents'],
	])('opens %s on « %s »', (address, name) => {
		draw(address);
		expect(open()).toBe(name);
	});

	it('writes the tab picked in the address, and offers to add what it lists', async () => {
		draw('/admin/talents');
		expect(screen.getByRole('link', { name: 'Nouveau talent' })).toHaveAttribute('href', '/admin/talents/new');
		await fireEvent.click(screen.getByRole('tab', { name: 'Catégories' }));
		await tick();
		expect(location.search).toBe('?onglet=categories');
		expect(screen.getByRole('button', { name: 'Nouvelle catégorie' })).toBeInTheDocument();
	});

	it('follows the address changed by the menu', async () => {
		draw('/admin/talents?onglet=categories');
		history.replaceState(null, '', '/admin/talents');
		arriveAt('/admin/talents');
		await tick();
		expect(open()).toBe('Talents');
	});
});

describe('the list', () => {
	it('says how many there are', () => {
		draw('/admin/talents');
		expect(screen.getByText('2 talents')).toBeInTheDocument();
	});

	it('opens a Talent from its row, and leaves the link of its name to the router', async () => {
		draw('/admin/talents');
		await fireEvent.click(table().getAllByText('Chef')[0]);
		expect(goto).toHaveBeenCalledWith('/admin/talents/t1');

		goto.mockClear();
		const link = table().getByRole('link', { name: 'Anna Blum' });
		let reached = false;
		const router = () => (reached = true);
		document.addEventListener('click', router);
		link.addEventListener('click', (event) => event.preventDefault(), { once: true });
		await fireEvent.click(link);
		document.removeEventListener('click', router);
		expect(link).toHaveAttribute('href', '/admin/talents/t1');
		// SvelteKit reads the click there: stopped before, the whole page would be loaded again.
		expect(reached).toBe(true);
		expect(goto).not.toHaveBeenCalled();
	});
});

describe('the order of the categories', () => {
	const arrow = (name: string) => table().getByRole('button', { name });

	it('switches off what leads nowhere, and sends nothing for it', async () => {
		draw('/admin/talents?onglet=categories');
		expect(arrow('Monter « Arts »')).toHaveAttribute('aria-disabled', 'true');
		expect(arrow('Descendre « Danse »')).toHaveAttribute('aria-disabled', 'true');
		expect(arrow('Descendre « Arts »')).toHaveAttribute('aria-disabled', 'false');
		await fireEvent.click(arrow('Monter « Arts »'));
		expect(received).toEqual([]);
	});

	it('keeps the keyboard on the button pressed, in its new place', async () => {
		const view = draw('/admin/talents?onglet=categories');
		update.mockImplementationOnce(async () => {
			const [arts, cuisine, danse] = categories;
			await view.rerender({ component: Talents, data: { talents: [], categories: [cuisine, arts, danse] } } as never);
		});
		const pressed = arrow('Monter « Cuisine »');
		pressed.focus();
		await fireEvent.click(pressed);

		await waitFor(() => expect(toastsShown()).toEqual(['Fait']));
		expect(received.map((form) => [form.get('id'), form.get('direction')])).toEqual([['c2', 'up']]);
		await waitFor(() => expect(arrow('Monter « Cuisine »')).toHaveAttribute('aria-disabled', 'true'));
		expect(document.activeElement).toBe(arrow('Monter « Cuisine »'));
	});
});

describe('the deletion of a category', () => {
	it('that has Talents says how many and that they stay in it, and asks nothing', async () => {
		draw('/admin/talents?onglet=categories');
		await choose(table().getByRole('button', { name: menuName('Arts') }), 'Supprimer');
		const dialog = screen.getByRole('dialog', { name: 'Cette catégorie a des talents' });
		expect(dialog).toHaveTextContent('3 talents sont dans « Arts ».');
		expect(dialog).toHaveTextContent('ils y restent');
		expect(within(dialog).queryByRole('button', { name: /Supprimer/ })).toBeNull();
	});

	it('that has none is asked first', async () => {
		draw('/admin/talents?onglet=categories');
		await choose(table().getByRole('button', { name: menuName('Cuisine') }), 'Supprimer');
		expect(screen.getByRole('dialog', { name: 'Supprimer la catégorie' })).toHaveTextContent('Aucun talent n’est dans « Cuisine ».');
	});
});

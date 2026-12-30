/** Below `lg`, a list opens on its content: its filters are in a drawer, one tap away. */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Reservations from '../../src/routes/(admin)/admin/reservations/+page.svelte';
import { goto } from './app-navigation.ts';
import { settle, start } from './app-navigating.svelte.ts';
import WithToasts from './WithToasts.svelte';

const goTo = (address: string) => history.replaceState(null, '', address);
const shown = () => decodeURIComponent(location.pathname + location.search);

const data = (filters: Partial<{ search: string; status: string; seating: string; sort: string }> = {}, found = 12) => ({
	reservations: [],
	seatings: { upcoming: [{ id: 's1', label: 'Table d’hiver · mar. 29 déc. · 19 h 00' }], past: [{ id: 's0', label: 'Table d’été · ven. 3 juil. · 19 h 00' }] },
	total: 66,
	found,
	page: 1,
	pageCount: 1,
	balance: null,
	filters: { search: '', status: '', seating: '', sort: '', ...filters },
});
const draw = (address = '/admin/reservations', given = data()) => {
	goTo(address);
	return render(Reservations, { data: given as never });
};
const drawer = () => screen.getByRole('dialog', { name: 'Filtres' });
const open = async (name = 'Filtres') => {
	await fireEvent.click(screen.getByRole('button', { name }));
	await tick();
};

beforeEach(() => {
	settle();
	goto.mockImplementation(async (url) => goTo(String(url)));
});
afterEach(() => {
	goto.mockReset();
	goTo('/');
});

describe('the drawer of filters', () => {
	it('says how many are on, the search and the order aside', () => {
		draw('/admin/reservations?status=confirmed&seating=s1', data({ status: 'confirmed', seating: 's1', search: 'a', sort: 'booked' }));
		expect(screen.getByRole('button', { name: 'Filtres (2)' })).toBeInTheDocument();
		expect(screen.getByText('12 sur 66 réservations')).toBeInTheDocument();
	});

	it('holds the other fields, which apply at once', async () => {
		draw();
		expect(screen.queryByRole('dialog')).toBeNull();
		await open();
		await fireEvent.change(within(drawer()).getByLabelText('Filtrer par statut'), { target: { value: 'cancelled' } });
		expect(shown()).toBe('/admin/reservations?status=cancelled');
		expect(within(drawer()).getByRole('group', { name: 'Passées' })).toBeInTheDocument();
	});

	it('keeps in sight the button that shows the results', async () => {
		draw();
		await open();
		const end = drawer().querySelector<HTMLElement>('[data-drawer-end]')!;
		expect(within(end).getByRole('button', { name: /^Voir le/ })).toBeInTheDocument();
		// At the very end: what would come after it would push it out of sight.
		expect(end.parentElement?.lastElementChild).toBe(end);
	});

	it('goes back to the first page on another choice', async () => {
		draw('/admin/reservations?page=3');
		await fireEvent.change(screen.getByLabelText('Trier par'), { target: { value: 'booked' } });
		expect(shown()).toBe('/admin/reservations?sort=booked');
	});

	it('empties every filter with « Réinitialiser »', async () => {
		draw('/admin/reservations?status=cancelled&q=a', data({ status: 'cancelled', search: 'a' }));
		await open('Filtres (1)');
		await fireEvent.click(within(drawer()).getByRole('button', { name: 'Réinitialiser' }));
		expect(shown()).toBe('/admin/reservations');
	});

	it('closes with « Fermer » or Escape, and gives the keyboard back to « Filtres »', async () => {
		draw();
		const filters = screen.getByRole('button', { name: 'Filtres' });
		filters.focus();
		await open();
		await fireEvent.click(within(drawer()).getByRole('button', { name: 'Fermer' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(document.activeElement).toBe(filters);

		await open();
		// A tap on an empty part of the panel may leave the keyboard on nothing.
		(document.activeElement as HTMLElement).blur();
		await fireEvent.keyDown(document.body, { key: 'Escape' });
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it.each([
		[12, 'Voir les 12 résultats'],
		[1, 'Voir le résultat'],
		[0, 'Aucun résultat'],
	])('closes with a button that says what it shows: %i', async (found, name) => {
		draw('/admin/reservations', data({}, found));
		await open();
		await fireEvent.click(within(drawer()).getByRole('button', { name }));
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('does not say the former number while the server answers, then the new one', async () => {
		const view = draw();
		await open();
		start(new URL('/admin/reservations?status=pending', location.href), 'goto', false);
		await tick();
		expect(within(drawer()).queryByRole('button', { name: 'Voir les 12 résultats' })).toBeNull();
		expect(within(drawer()).getByRole('button', { name: 'Voir les résultats' })).toBeInTheDocument();
		settle();
		await view.rerender({ data: data({ status: 'pending' }, 3) as never });
		expect(within(drawer()).getByRole('button', { name: 'Voir les 3 résultats' })).toBeInTheDocument();
	});
});

describe('the other lists', () => {
	const lists: [string, () => Promise<{ default: unknown }>, object, string][] = [
		['Demandes', () => import('../../src/routes/(admin)/admin/demandes/+page.svelte'), { demandes: [], inquiryType: 'other', status: 'lost', search: '', period: '', from: '', to: '', linked: '', sort: '', filtered: true }, 'Filtres (2)'],
		['Clients', () => import('../../src/routes/(admin)/admin/clients/+page.svelte'), { guests: [], total: 0, page: 1, pageCount: 1, search: '', sort: 'last-visit', tag: 'Presse', tags: ['Presse'], erased: false }, 'Filtres (1)'],
		['Cartes cadeaux', () => import('../../src/routes/(admin)/admin/cartes-cadeaux/+page.svelte'), { cards: [], search: '', status: 'used_up', issued: false }, 'Filtres (1)'],
		['Liste d’attente', () => import('../../src/routes/(admin)/admin/waitlist/+page.svelte'), { lines: [], seatings: [], filters: { session: '', notified: 'pending' } }, 'Filtres (1)'],
		['Emails', () => import('../../src/routes/(admin)/admin/emails/+page.svelte'), { emails: [], total: 0, filters: { status: '', type: '' } }, 'Filtres'],
		['Événements', () => import('../../src/routes/(admin)/admin/events/+page.svelte'), { events: [], servedKinds: {}, completeness: {}, filter: 'draft', sort: 'modified' }, 'Filtres (1)'],
	];

	it.each(lists)('%s: one button opens its filters', async (_name, component, given, button) => {
		const Page = (await component()).default;
		render(WithToasts, { component: Page, data: given, form: null } as never);
		await open(button);
		expect(within(drawer()).getByRole('button', { name: 'Aucun résultat' })).toBeInTheDocument();
		expect(within(drawer()).getAllByRole('combobox').length).toBeGreaterThan(0);
	});
});

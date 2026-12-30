/**
 * The list of Events: its groups, what each line says, and the two windows of « Supprimer ».
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Events from '../../src/routes/(admin)/admin/events/+page.svelte';
import { goto } from './app-navigation.ts';
import { choose, menuItem, menuItems, menuName, openMenu } from './row-menu.ts';
import WithToasts from './WithToasts.svelte';

const event = (id: string, titleFr: string, more: object = {}) => ({
	id, titleFr, titleEn: null, locationFr: 'Lyon', locationEn: null, visibility: 'public', isSpotlight: false,
	startDate: '2099-02-11T00:00:00Z', endDate: '2099-02-11T22:00:00Z', timeZone: 'Europe/Paris', updatedAt: '2026-12-01T00:00:00Z',
	coverMedia: null, ...more,
});
const events = [
	event('e1', 'Table d’hiver'),
	event('e2', 'Printemps', { visibility: 'draft', startDate: null, endDate: null }),
	event('e3', 'Braises', { isSpotlight: true }),
];
const draw = (more: object = {}) =>
	render(WithToasts, {
		component: Events as never,
		data: {
			events,
			servedKinds: {},
			completeness: {},
			standings: {
				e1: { over: false, when: 'Dans 4 semaines', places: '31 / 72 places' },
				e2: { over: false, when: null, places: null },
				e3: { over: true, when: 'Terminé', places: '12 personnes' },
			},
			reservationCounts: { e1: 20 },
			filter: 'all',
			sort: 'next',
			...more,
		},
		form: null,
	});

beforeEach(() => goto.mockReset());
afterEach(cleanup);

/** One list of lines, the same on a computer and on a phone. */
const SIZES = [['every screen', () => within(document.querySelector<HTMLElement>('[data-events]')!)]] as const;

const deleteOf = (list: ReturnType<typeof within>, title: string) =>
	choose(list.getByRole('button', { name: menuName(title) }), 'Supprimer');

describe.each(SIZES)('the list of Events on %s', (_size, list) => {
	it('is in groups, each row saying when it is and how full', () => {
		draw();
		expect(list().getAllByRole('heading').map((h) => h.textContent!.trim()).filter((t) => !events.some((e) => e.titleFr === t)))
			.toEqual(['En cours et à venir', 'Brouillons', 'Passés']);
		expect(list().getByText('Dans 4 semaines')).toBeInTheDocument();
		expect(list().getByText('31 / 72 places')).toBeInTheDocument();
		expect(list().getByText('12 personnes')).toBeInTheDocument();
		expect(list().getByText('À la une, mais terminé')).toBeInTheDocument();
		expect(list().getByRole('link', { name: 'Changer' })).toHaveAttribute('href', '/admin/events?filter=public');
	});

	it('has no group in another order', () => {
		draw({ sort: 'title' });
		expect(screen.queryByText('En cours et à venir')).toBeNull();
		expect(screen.queryByText('Passés')).toBeNull();
	});

	it('opens the Event at a click on the row, not at one on what the row holds', async () => {
		draw();
		const link = list().getByRole('link', { name: 'Changer' });
		link.addEventListener('click', (click) => click.preventDefault());
		await fireEvent.click(link);
		expect(goto).not.toHaveBeenCalled();
		await fireEvent.click(list().getByText('31 / 72 places'));
		expect(goto).toHaveBeenCalledWith('/admin/events/e1');
	});

	it('offers no deletion for an Event with Reservations', async () => {
		draw();
		await deleteOf(list(), 'Table d’hiver');
		const window = within(screen.getByRole('dialog'));
		expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
			'Cet événement a 20 réservations et ne peut pas être supprimé. Passez-le en brouillon pour le retirer du site.'
		);
		expect(window.getByRole('link', { name: 'Ouvrir l’événement' })).toHaveAttribute('href', '/admin/events/e1');
		expect(window.queryByRole('button', { name: /Supprimer/ })).toBeNull();
		await fireEvent.click(window.getByRole('button', { name: 'Fermer' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(goto).not.toHaveBeenCalled();
	});

	it('asks before it deletes one without', async () => {
		draw();
		await deleteOf(list(), 'Printemps');
		const dialog = screen.getByRole('dialog', { name: 'Supprimer « Printemps » ?' });
		expect(dialog).toHaveAccessibleDescription('Ses menus, photos, tâches et codes promo seront supprimés. C’est définitif.');
		expect(within(dialog).getByRole('button', { name: 'Supprimer l’événement' })).toBeInTheDocument();
		expect(within(dialog).getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
	});
});

describe('a line of the list of Events', () => {
	const lines = () => [...document.querySelectorAll('[data-events] li')].map((line) => line.textContent!.replace(/\s+/g, ' ').trim());

	it('says the name, the dates and the place, then where the Event stands', () => {
		draw({ completeness: { e2: { complete: 3, total: 5, tabs: [{ title: 'Menu', warnings: ['x'] }, { title: 'Photos', warnings: [] }] } } });
		expect(lines()).toEqual([
			'Table d’hiver 11 févr. 2099 Lyon Dans 4 semaines 31 / 72 places Public',
			'Printemps — Lyon Brouillon 3/5',
			'Braises 11 févr. 2099 Lyon Terminé 12 personnes Public À la une, mais terminé Changer',
		]);
		expect(screen.getByText('3/5')).toHaveAccessibleName('À compléter : Menu');
		expect(screen.queryByRole('table')).toBeNull();
	});

	it('shows the photo of the Event when it has one', () => {
		draw({ events: [event('e1', 'Table d’hiver', { coverMedia: { url: '/media/table.jpg' } })] });
		expect(document.querySelector('[data-events] li img')).toHaveAttribute('src', '/media/table.jpg');
	});
});

describe('the order', () => {
	it('is « Prochains d’abord » to begin with', () => {
		draw();
		expect((screen.getByLabelText('Trier par') as HTMLSelectElement).value).toBe('next');
		expect(screen.getByRole('option', { name: 'Prochains d’abord' })).toBeInTheDocument();
	});
});

describe.each(SIZES)('a row of the list of Events on %s', (_size, list) => {
	const title = () => list().getByRole('link', { name: 'Table d’hiver' });
	const menu = () => list().getByRole('button', { name: menuName('Table d’hiver') });

	it('has its title as a link, and « Modifier » goes to the same page', async () => {
		draw();
		expect(title()).toHaveAttribute('href', '/admin/events/e1');
		await openMenu(menu());
		expect(menuItem('Modifier')).toHaveAttribute('href', '/admin/events/e1');
		expect(menuItems().map((item) => item.textContent!.trim())).toEqual(['Modifier', 'Dupliquer', 'Supprimer']);
	});

	it('opens at a click elsewhere, in a new tab with Ctrl, and not when text is selected', async () => {
		const open = vi.spyOn(window, 'open').mockReturnValue(null);
		draw();
		const elsewhere = list().getByText('Dans 4 semaines');
		await fireEvent.click(elsewhere);
		expect(goto).toHaveBeenCalledWith('/admin/events/e1');

		goto.mockReset();
		await fireEvent.click(elsewhere, { ctrlKey: true });
		expect(open).toHaveBeenCalledWith('/admin/events/e1', '_blank', 'noopener');
		const selected = vi.spyOn(window, 'getSelection').mockReturnValue({ toString: () => 'Dans' } as Selection);
		await fireEvent.click(elsewhere);
		expect(goto).not.toHaveBeenCalled();
		selected.mockRestore();
		open.mockRestore();
	});

	it('asks for the Days of a copy from the ⋮, and gets the keyboard back', async () => {
		draw();
		await choose(menu(), 'Dupliquer');
		const window = await screen.findByRole('dialog', { name: 'Dupliquer l’événement' });
		await fireEvent.click(within(window).getByRole('button', { name: 'Annuler' }));
		await waitFor(() => expect(menu()).toHaveFocus());
	});
});

/**
 * What is chosen on a list of the admin lives in its address: a filter changes the address,
 * the address changes the menus, and there is always a way back to the whole list.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Reservations from '../../src/routes/(admin)/admin/reservations/+page.svelte';
import Events from '../../src/routes/(admin)/admin/events/+page.svelte';
import Demandes from '../../src/routes/(admin)/admin/demandes/+page.svelte';
import Clients from '../../src/routes/(admin)/admin/clients/+page.svelte';
import GiftCards from '../../src/routes/(admin)/admin/cartes-cadeaux/+page.svelte';
import WithToasts from './WithToasts.svelte';
import Emails from '../../src/routes/(admin)/admin/emails/+page.svelte';
import Waitlist from '../../src/routes/(admin)/admin/waitlist/+page.svelte';
import EventBookings from '../../src/routes/(admin)/admin/events/[id]/Reservations.svelte';
import TalentsTab from '../../src/routes/(admin)/admin/talents/TalentsTab.svelte';
import { arriveFrom, goto } from './app-navigation.ts';
import { navigating, settle, start } from './app-navigating.svelte.ts';

const goTo = (address: string) => history.replaceState(null, '', address);
/** The address on screen, as typed in the bar. */
const shown = () => decodeURIComponent(location.pathname + location.search).replaceAll('+', ' ');
/** What is written waits for the typing to stop. */
const after = async (ms = 0) => {
	await tick();
	vi.advanceTimersByTime(ms);
	await tick();
};
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement).value;
const reset = () => screen.queryByRole('button', { name: 'Réinitialiser' });
const noResult = () => screen.queryByText('Aucun résultat pour ces filtres.');

beforeEach(() => {
	vi.useFakeTimers();
	settle();
	goto.mockImplementation(async (url) => goTo(String(url)));
});
afterEach(() => {
	vi.useRealTimers();
	goto.mockReset();
	goTo('/');
});

const booking = (id: string, guestName: string, status: string, seatingId = 's1') => ({
	id, guestName, guestEmail: 'guest@example.com', guestPhone: '+33612345678', quantity: 2, totalAmount: 20000, depositAmount: 20000, balanceAmount: 0,
	currency: 'EUR', status, createdAt: '2026-12-08T10:00:00Z', seatingId, eventTitle: 'Table d’hiver', searchAlso: ['Winter table'],
	sessionTitle: 'Dîner', titled: false, timeZone: 'Europe/Paris', sessionStartTime: '2026-12-20T18:30:00Z', paymentStatus: 'succeeded', isComp: false,
	origin: 'online', balanceSettledAt: null, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, arrived: 0, dietaryRequirements: null,
});

describe('Réservations', () => {
	const data = {
		reservations: [], total: 2, found: 0, page: 1, pageCount: 1, balance: null,
		seatings: { upcoming: [{ id: 's1', label: 'Table d’hiver · mar. 29 déc. · 19 h 00' }], past: [] },
		filters: { search: '', status: '', seating: '', sort: '' },
	};
	const draw = (address: string, filters: object = {}) => {
		goTo(address);
		return render(Reservations, { data: { ...data, filters: { ...data.filters, ...filters } } as never });
	};

	it('writes a filter in the address, at once, and asks the server', async () => {
		draw('/admin/reservations');
		await change('Filtrer par statut', 'cancelled');
		expect(shown()).toBe('/admin/reservations?status=cancelled');
		expect(goto).toHaveBeenCalledOnce();
		expect(goto.mock.calls[0][1]).toEqual({ replace: true, reset: false });
	});

	it('writes the search once the typing stops', async () => {
		draw('/admin/reservations');
		await type('Rechercher', 'vasseur etienne');
		await after(300);
		expect(shown()).toBe('/admin/reservations?q=vasseur etienne');
	});

	it('shows in the fields what was asked, and offers the whole list when nothing is found', async () => {
		draw('/admin/reservations?q=rault&status=confirmed&seating=s1', { search: 'rault', status: 'confirmed', seating: 's1' });
		expect(value('Rechercher')).toBe('rault');
		expect(value('Filtrer par statut')).toBe('confirmed');
		expect(value('Filtrer par séance')).toBe('s1');
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		await after(300);
		expect(shown()).toBe('/admin/reservations');
	});

	it('says in the address of each other page what the list shows', () => {
		goTo('/admin/reservations?q=a&status=pending&page=2');
		render(Reservations, { data: { ...data, found: 60, page: 2, pageCount: 3, filters: { search: 'a', status: 'pending', seating: '', sort: '' } } as never });
		expect(screen.getByRole('link', { name: 'Précédent' })).toHaveAttribute('href', '/admin/reservations?q=a&status=pending');
		expect(screen.getByRole('link', { name: 'Suivant' })).toHaveAttribute('href', '/admin/reservations?q=a&status=pending&page=3');
		expect(screen.getByRole('link', { name: 'Télécharger le tableau (pour Excel)' })).toHaveAttribute('href', '/admin/export/reservations?status=pending&search=a');
	});

	it('writes one line a booking under the day of its meal, the same at every width', () => {
		const row = (id: string, guestName: string, day: string, more: object = {}) => ({
			id, guestName, guestEmail: `${id}@example.com`, quantity: 2, totalAmount: 11000, balanceAmount: 0, currency: 'EUR', status: 'confirmed', origin: 'online',
			paymentStatus: 'succeeded', eventTitle: 'Table d’hiver', mealTime: 'mer. 30 déc. · 19 h 00', hour: '19 h 00', seatingTitle: '', day, bookedOn: '22 déc.', createdAt: '2026-12-22T10:00:00Z', arrived: 0, ...more,
		});
		const reservations = [
			row('b1', 'Karim Benali', 'next 2026-12-30', { quantity: 4, totalAmount: 22000, balanceAmount: 14000, dietaryRequirements: 'Sans gluten', seatingTitle: 'Premier service' }),
			row('b2', 'Paul Renaud', 'next 2026-12-30', { arrived: 1, origin: 'walk_in' }),
			row('b3', 'Victor Lang', 'next 2026-12-31', { status: 'cancelled' }),
			row('b4', 'Omar Haddad', 'past 2026-12-20'),
		];
		const groups = {
			'next 2026-12-30': { label: 'Mer. 30 décembre', count: 7 },
			'next 2026-12-31': { label: 'Jeu. 31 décembre', count: 1 },
			'past 2026-12-20': { label: 'Dim. 20 décembre', count: 1 },
		};
		goTo('/admin/reservations');
		render(Reservations, { data: { ...data, found: 4, reservations, groups } as never });
		const read = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

		expect(screen.queryByRole('table')).toBeNull();
		const days = screen.getAllByRole('region');
		expect(days.map((day) => read(within(day).getByRole('heading').parentElement!))).toEqual(['Mer. 30 décembre 7 réservations', 'Jeu. 31 décembre 1 réservation', 'Dim. 20 décembre 1 réservation']);
		// Said once, where the meals that are over begin.
		expect(screen.getAllByText('Repas passés')).toHaveLength(1);
		expect(days[2].previousElementSibling).toHaveTextContent('Repas passés');
		expect(within(days[0]).getAllByRole('listitem').map(read)).toEqual([
			'4 personnes Karim Benali Régime b1@example.com 19 h 00, Table d’hiver · Premier service Réservée le 22 déc. 220,00 € Reste 140,00 €',
			'2 personnes Paul Renaud b2@example.com 19 h 00, Table d’hiver · 1 / 2 arrivées · Walk-in Réservée le 22 déc. 110,00 € Payé',
		]);
		expect(read(within(days[1]).getByRole('listitem'))).toContain('110,00 € Annulée');
		expect(within(days[0]).getByText('Régime').parentElement).toHaveAttribute('title', 'Allergies ou régime : Sans gluten');
	});

	it('writes no day, and the whole date of each meal, under a search', () => {
		const found = { id: 'b1', guestName: 'Clémence Rault', guestEmail: null, quantity: 2, totalAmount: 5000, currency: 'EUR', status: 'confirmed', origin: 'online', paymentStatus: 'succeeded', eventTitle: 'Table d’hiver', mealTime: 'mar. 29 déc. · 19 h 00', hour: '19 h 00', day: null, bookedOn: '22 déc.', createdAt: '2026-12-22T10:00:00Z', arrived: 0 };
		draw('/admin/reservations?q=rault', { search: 'rault' }).rerender({ data: { ...data, found: 1, reservations: [found], groups: {}, filters: { ...data.filters, search: 'rault' } } as never });
		expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
		expect(screen.getByRole('listitem')).toHaveTextContent('mar. 29 déc. · 19 h 00, Table d’hiver');
	});

	it('opens a booking from anywhere in its row, and leaves the name to its link', async () => {
		goTo('/admin/reservations');
		const row = {
			id: 'b1', guestName: 'Clémence Rault', guestEmail: 'clemence@example.com', quantity: 2, totalAmount: 5000, currency: 'EUR', status: 'confirmed',
			origin: 'online', paymentStatus: 'none', eventTitle: 'Table d’hiver', mealTime: 'mar. 29 déc. · 19 h 00', bookedOn: '22 déc.', createdAt: '2026-12-22T10:00:00Z', arrived: 0,
		};
		render(Reservations, { data: { ...data, found: 1, reservations: [row] } as never });
		for (const name of screen.getAllByRole('link', { name: 'Clémence Rault' })) {
			name.addEventListener('click', (event) => event.preventDefault(), { once: true });
			await fireEvent.click(name, { ctrlKey: true });
		}
		expect(goto).not.toHaveBeenCalled();
		await fireEvent.click(within(screen.getByRole('listitem')).getByText('mar. 29 déc. · 19 h 00'));
		expect(goto).toHaveBeenCalledExactlyOnceWith('/admin/reservations/b1');
	});

	it('reads the address again after a Back', () => {
		arriveFrom('/admin/reservations/606aa1b0-1', 'popstate');
		draw('/admin/reservations?q=rault', { search: 'rault' });
		expect(value('Rechercher')).toBe('rault');
	});
});

describe('Événements', () => {
	const event = (id: string, titleFr: string) => ({
		id, titleFr, titleEn: null, locationFr: 'Paris', locationEn: null, startDate: '2026-12-30T18:00:00Z', endDate: '2026-12-30T22:00:00Z',
		timeZone: 'Europe/Paris', visibility: 'public', isPortfolio: false, coverMedia: null,
	});
	const draw = (address: string, data: object = {}) => {
		goTo(address);
		return render(Events, { data: { events: [event('e1', 'Table d’hiver'), event('e2', 'Dîner d’été')], servedKinds: {}, completeness: {}, filter: 'all', sort: 'modified', ...data } as never, form: null as never });
	};

	it('searches in the page, and keeps the order and the filter in the address', async () => {
		draw('/admin/events?sort=title&q=hiver', { sort: 'title' });
		expect(value('Rechercher un événement')).toBe('hiver');
		expect(screen.queryAllByText('Dîner d’été')).toHaveLength(0);
		await type('Rechercher un événement', 'ete');
		await after();
		expect(shown()).toBe('/admin/events?sort=title&q=ete');
		expect(screen.getByRole('link', { name: 'Brouillons' })).toHaveAttribute('href', '/admin/events?filter=draft&sort=title&q=ete');
	});

	it('asks the server for another order, in place of the address', async () => {
		draw('/admin/events');
		await change('Trier par', 'title');
		expect(shown()).toBe('/admin/events?sort=title');
		expect(goto.mock.calls[0][1]).toEqual({ replace: true, reset: false });
	});

	it('offers the whole list when a filter leaves nothing', async () => {
		draw('/admin/events?filter=draft&sort=title', { filter: 'draft', sort: 'title', events: [] });
		expect(noResult()).toBeInTheDocument();
		expect(reset()).toBeInTheDocument();
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		expect(shown()).toBe('/admin/events?sort=title');
	});
});

describe('the talents', () => {
	const talents = [{ id: 't1', firstName: 'Nora', lastName: 'Bel', roleEn: 'Chef', bioEn: '', published: true }];

	it('keeps the search in the address, beside the tab', async () => {
		goTo('/admin/talents?onglet=talents&q=nora');
		render(TalentsTab, { talents });
		expect(value('Rechercher un talent')).toBe('nora');
		await type('Rechercher un talent', 'zzz');
		await after();
		expect(shown()).toBe('/admin/talents?onglet=talents&q=zzz');
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		await after();
		expect(shown()).toBe('/admin/talents?onglet=talents');
		expect(screen.getAllByText('Nora Bel').length).toBeGreaterThan(0);
	});
});

describe('Demandes', () => {
	const data = { demandes: [], inquiryType: '', status: '', search: '', period: '', from: '', to: '', linked: '', sort: '', filtered: false };
	const draw = (address: string, given: Partial<typeof data> = {}) => {
		goTo(address);
		return render(Demandes, { data: { ...data, ...given } as never });
	};

	it('applies a menu as soon as it is changed, with no button to apply', async () => {
		draw('/admin/demandes');
		expect(screen.queryByRole('button', { name: /Appliquer/ })).toBeNull();
		await change('Statut', 'lost');
		expect(shown()).toBe('/admin/demandes?status=lost');
		expect(goto.mock.calls[0][1]).toEqual({ replace: true, reset: false });
	});

	it('shows in the menus what the answer was asked, and empties them when reset', async () => {
		const view = draw('/admin/demandes?type=private_event&status=lost&sort=oldest', { inquiryType: 'private_event', status: 'lost', sort: 'oldest', filtered: true });
		expect([value('Type'), value('Statut'), value('Tri')]).toEqual(['private_event', 'lost', 'oldest']);
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		expect(shown()).toBe('/admin/demandes?sort=oldest');
		await view.rerender({ data: { ...data, sort: 'oldest' } as never });
		expect([value('Type'), value('Statut'), value('Tri')]).toEqual(['', '', 'oldest']);
		expect(reset()).toBeNull();
	});

	it('empties the dates with the custom period', async () => {
		draw('/admin/demandes?period=custom&from=2026-01-01&to=2026-01-31', { period: 'custom', from: '2026-01-01', to: '2026-01-31', filtered: true });
		await change('Période reçue', '7d');
		await after(300);
		expect(shown()).toBe('/admin/demandes?period=7d');
	});
});

describe('Clients', () => {
	const data = { guests: [], total: 0, page: 1, pageCount: 1, search: '', sort: 'last-visit', tag: '', tags: ['Presse'], erased: false };
	const draw = (address: string, given: object = {}) => {
		goTo(address);
		return render(Clients, { data: { ...data, ...given } as never });
	};

	it('keeps the order through a search, and the name typed through another order', async () => {
		draw('/admin/clients?sort=amount&page=2', { sort: 'amount' });
		await type('Rechercher', 'helene');
		await after(300);
		expect(shown()).toBe('/admin/clients?sort=amount&search=helene');
		await type('Rechercher', 'helene m');
		await change('Trier par', 'visits');
		expect(shown()).toBe('/admin/clients?sort=visits&search=helene m');
		expect(value('Rechercher')).toBe('helene m');
	});

	it('filters by a tag as soon as it is picked, and offers the whole list when nothing is found', async () => {
		draw('/admin/clients?sort=visits', { sort: 'visits' });
		await change('Filtrer par tag', 'Presse');
		expect(shown()).toBe('/admin/clients?sort=visits&tag=Presse');
		cleanup();
		draw('/admin/clients?sort=visits&tag=Presse', { sort: 'visits', tag: 'Presse' });
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		expect(shown()).toBe('/admin/clients?sort=visits');
	});
});

describe('Cartes cadeaux', () => {
	const draw = (address: string, given: object = {}) => {
		goTo(address);
		return render(WithToasts, { component: GiftCards, data: { cards: [], search: '', status: '', issued: false, ...given }, form: null } as never);
	};

	it('says in the menu what the list shows, when the page is opened again', () => {
		draw('/admin/cartes-cadeaux?status=cancelled', { status: 'cancelled' });
		expect(value('Statut')).toBe('cancelled');
		expect(noResult()).toBeInTheDocument();
		expect(reset()).toBeInTheDocument();
	});

	it('searches while it is typed, and applies the status at once', async () => {
		draw('/admin/cartes-cadeaux');
		expect(reset()).toBeNull();
		await change('Statut', 'used_up');
		await type('Rechercher', 'Marchetti Hélène');
		await after(300);
		expect(shown()).toBe('/admin/cartes-cadeaux?status=used_up&search=Marchetti Hélène');
	});
});

describe('Liste d’attente', () => {
	it('applies a filter at once, and offers the whole list when nothing is found', async () => {
		goTo('/admin/waitlist?session=s1');
		render(Waitlist, { data: { lines: [], seatings: [{ id: 's1', title: 'Table d’hiver' }], filters: { session: 's1', notified: '' } } as never });
		expect(value('Repas')).toBe('s1');
		await change('Statut', 'pending');
		expect(shown()).toBe('/admin/waitlist?session=s1&notified=pending');
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		expect(shown()).toBe('/admin/waitlist');
		expect(screen.queryByRole('button', { name: /Appliquer/ })).toBeNull();
	});
});

describe('Emails', () => {
	it('applies a filter at once, and offers the whole list when nothing is found', async () => {
		goTo('/admin/emails?status=failed');
		render(Emails, { data: { emails: [], total: 0, filters: { status: 'failed', type: '' } } as never });
		expect(value('Statut')).toBe('failed');
		await change('Type', 'event_reminder');
		expect(shown()).toBe('/admin/emails?status=failed&type=event_reminder');
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		expect(shown()).toBe('/admin/emails');
		expect(screen.queryByRole('button', { name: /Appliquer/ })).toBeNull();
	});
});

describe('the bookings of an Event', () => {
	it('are found as they were left, under the same tab', async () => {
		goTo('/admin/events/e1?status=cancelled#reservations');
		const reservations = [booking('606aa1b0-1', 'Clémence Rault', 'confirmed'), booking('9fe12c44-1', 'Étienne Vasseur', 'cancelled')];
		render(EventBookings, { data: { event: { id: 'e1', depositType: 'percent', depositValue: 100 }, reservations } });
		expect(value('Filtrer par statut')).toBe('cancelled');
		expect(screen.queryAllByText('Clémence Rault')).toHaveLength(0);
		await type('Rechercher', 'vaseur');
		await after();
		expect(location.pathname + location.search + location.hash).toBe('/admin/events/e1?status=cancelled&q=vaseur#reservations');
	});
});

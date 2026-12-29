/**
 * What is chosen on a list of the admin lives in its address: a filter changes the address,
 * the address changes the menus, and there is always a way back to the whole list.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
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
import TalentsTab from '../../src/routes/(admin)/admin/team/TalentsTab.svelte';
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
	const BOOKINGS = [booking('606aa1b0-1', 'Clémence Rault', 'confirmed'), booking('9fe12c44-1', 'Étienne Vasseur', 'cancelled', 's2')];
	const draw = (address = '/admin/reservations') => {
		goTo(address);
		return render(Reservations, { data: { reservations: BOOKINGS } as never });
	};
	/** A guest is named in the table of a computer and on the cards of a phone. */
	const listed = () => ['Clémence Rault', 'Étienne Vasseur'].filter((name) => screen.queryAllByText(name).length > 0);

	it('writes a filter in the address, at once, without asking the server', async () => {
		draw();
		await change('Filtrer par Statut', 'cancelled');
		expect(shown()).toBe('/admin/reservations?status=cancelled');
		expect(goto).toHaveBeenCalledOnce();
		expect(goto.mock.calls[0][1]).toMatchObject({ shallow: true, replace: true });
		expect(listed()).toEqual(['Étienne Vasseur']);
	});

	it('writes the search while it is typed, and finds by name, number and phone', async () => {
		draw();
		for (const [typed, name] of [['vasseur etienne', 'Étienne Vasseur'], ['606AA1B0', 'Clémence Rault']]) {
			await type('Rechercher', typed);
			await after();
			expect(shown(), typed).toBe(`/admin/reservations?q=${typed}`);
			expect(listed(), typed).toEqual([name]);
		}
		await type('Rechercher', '06 12');
		expect(listed()).toEqual(['Clémence Rault', 'Étienne Vasseur']);
	});

	it('shows what the address says, when it opens', () => {
		draw('/admin/reservations?q=rault&status=confirmed&seating=s1');
		expect(value('Rechercher')).toBe('rault');
		expect(value('Filtrer par Statut')).toBe('confirmed');
		expect(value('Filtrer par Séance')).toBe('s1');
		expect(listed()).toEqual(['Clémence Rault']);
		expect(goto).not.toHaveBeenCalled();
	});

	it('shows the whole list for a status or a Seating that does not exist', async () => {
		draw('/admin/reservations?status=xyz&seating=gone');
		await after();
		expect(value('Filtrer par Statut')).toBe('');
		expect(value('Filtrer par Séance')).toBe('');
		expect(listed()).toEqual(['Clémence Rault', 'Étienne Vasseur']);
		expect(reset()).toBeNull();
	});

	it('empties the fields and the menus with « Réinitialiser », there only when something is filtered', async () => {
		draw();
		expect(reset()).toBeNull();
		await type('Rechercher', 'rault');
		await change('Filtrer par Statut', 'confirmed');
		await fireEvent.click(reset()!);
		await after();
		expect(shown()).toBe('/admin/reservations');
		expect(value('Rechercher')).toBe('');
		expect(value('Filtrer par Statut')).toBe('');
		expect(reset()).toBeNull();
	});

	it('says when nothing is found, with the way back to the whole list', async () => {
		draw('/admin/reservations?q=zzzz');
		expect(noResult()).toBeInTheDocument();
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		await after();
		expect(shown()).toBe('/admin/reservations');
		expect(noResult()).toBeNull();
		expect(listed()).toHaveLength(2);
	});

	it('gives the export the same choices', async () => {
		draw('/admin/reservations?q=rault&status=confirmed');
		expect(screen.getByRole('link', { name: 'Exporter CSV' })).toHaveAttribute(
			'href',
			'/admin/export/reservations?status=confirmed&search=rault',
		);
	});

	it('reads the address again after a Back', () => {
		arriveFrom('/admin/reservations/606aa1b0-1', 'popstate');
		draw('/admin/reservations?status=cancelled');
		expect(value('Filtrer par Statut')).toBe('cancelled');
		expect(listed()).toEqual(['Étienne Vasseur']);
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
		goTo('/admin/team?onglet=talents&q=nora');
		render(TalentsTab, { talents, categories: [] });
		expect(value('Rechercher un talent')).toBe('nora');
		await type('Rechercher un talent', 'zzz');
		await after();
		expect(shown()).toBe('/admin/team?onglet=talents&q=zzz');
		await fireEvent.click(screen.getByRole('button', { name: 'Tout afficher' }));
		await after();
		expect(shown()).toBe('/admin/team?onglet=talents');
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
	const entry = {
		id: 'w1', name: 'Nora Bel', email: 'nora@example.com', phone: null, quantity: 2, notified: false, expiresAt: '2027-01-01T10:00:00Z',
		createdAt: '2026-12-01T10:00:00Z', session: { id: 's1', title: 'Dîner', titled: false, startTime: '2026-12-30T18:00:00Z', timeZone: 'Europe/Paris', eventTitle: 'Table d’hiver' },
	};
	const data = { waitlistEntries: [entry], sessions: [{ id: 's1', title: 'Table d’hiver — Dîner' }], filters: { session: '', notified: '' } };

	it('applies a filter at once, and forgets what was ticked', async () => {
		goTo('/admin/waitlist');
		const view = render(Waitlist, { data: data as never });
		await fireEvent.click(screen.getAllByRole('checkbox')[1]);
		expect(screen.getByText('entrées sélectionnées', { exact: false })).toBeInTheDocument();
		await change('Filtrer par Statut', 'pending');
		expect(shown()).toBe('/admin/waitlist?notified=pending');
		await view.rerender({ data: { ...data, filters: { session: '', notified: 'pending' } } as never });
		expect(screen.queryByText('entrées sélectionnées', { exact: false })).toBeNull();
		expect(reset()).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /Appliquer/ })).toBeNull();
	});
});

describe('Emails', () => {
	it('applies a filter at once, and offers the whole list when nothing is found', async () => {
		goTo('/admin/emails?status=failed');
		render(Emails, { data: { emails: [], filters: { status: 'failed', type: '' } } as never });
		expect(value('Filtrer par Statut')).toBe('failed');
		await change('Filtrer par Type', 'event_reminder');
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
		expect(value('Filtrer par Statut')).toBe('cancelled');
		expect(screen.queryAllByText('Clémence Rault')).toHaveLength(0);
		await type('Rechercher', 'vaseur');
		await after();
		expect(location.pathname + location.search + location.hash).toBe('/admin/events/e1?status=cancelled&q=vaseur#reservations');
	});
});

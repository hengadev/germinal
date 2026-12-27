/**
 * The tabs of an event in the staff app: they open on the meal that is coming, and are found
 * again as they were left, after another tab, a reload or a Back.
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Aujourdhui from '../../src/lib/components/staff/aujourdhui/Aujourdhui.svelte';
import { closeSpotForm, openSpotForm } from '../../src/lib/components/staff/event-menu/spot-form.svelte.ts';
import { eventView, forgetEventView } from '../../src/lib/staff/event-view.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import EventPage from '../../src/routes/(staff)/staff/events/[id]/+page.svelte';
import { arriveFrom, goto, leaveFor } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';

const server = vi.fn<typeof fetch>();

const seating = (id: string, kind: 'lunch' | 'dinner', from: string, to: string) => ({
	id,
	serviceId: kind,
	serviceKind: kind,
	startTime: `2026-12-26T${from}:00.000Z`,
	endTime: `2026-12-26T${to}:00.000Z`,
	booked: 0,
	totalCapacity: 20,
	bookingsClosed: false,
	parties: [],
});
/** Lunch at 12 h and 13 h, dinner at 19 h and 21 h 15, in Paris. */
const seatings = [
	seating('l12', 'lunch', '11:00', '12:30'),
	seating('l13', 'lunch', '12:00', '13:30'),
	seating('d19', 'dinner', '18:00', '19:30'),
	seating('d21', 'dinner', '20:15', '21:45'),
];

const pageData = (day = '2026-12-26', readAt = '2026-12-26T18:42:00.000Z') => ({
	readAt,
	event: { id: 'e1', titleFr: 'Table d’hiver', titleEn: null, timeZone: 'Europe/Paris' },
	access: { day, canScan: true, canArrivees: true, canAujourdhui: true, canCuisine: true, canWalkIn: true, permissions: ['guest_list'] },
	staffRoleName: 'Accueil',
	arrivees: { day, seatings },
	aujourdhui: null,
	brief: { general: null, roles: [] },
	about: { days: [], place: [], moment: null },
	openTasks: 0,
	closeBookings: [],
	invite: [],
});

const draw = () => render(WithToasts, { component: EventPage as never, data: pageData() });
const address = () => Object.fromEntries(new URL(location.href).searchParams);
const tap = async (name: string | RegExp) => {
	await fireEvent.click(screen.getByRole('button', { name }));
	await vi.advanceTimersByTimeAsync(0);
};
const pressed = (name: string | RegExp) => screen.getByRole('button', { name }).getAttribute('aria-pressed') === 'true';
const search = () => screen.getByRole('searchbox') as HTMLInputElement;
const scrolled = () => document.documentElement.scrollTop;
const scrollTo = (top: number) => (document.documentElement.scrollTop = top);
/** Half past one in the afternoon in Paris: lunch is being served. */
const atLunch = () => vi.setSystemTime(new Date('2026-12-26T12:30:00Z'));

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date('2026-12-26T18:40:00Z'));
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	vi.stubGlobal('fetch', server);
	server.mockImplementation(async () => new Response(null, { status: 204 }));
	Element.prototype.scrollIntoView = () => {};
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	// It lays nothing out either: here, all that is drawn is displayed.
	Object.defineProperty(HTMLElement.prototype, 'offsetParent', { configurable: true, get: () => document.body });
	// The browser of the tests scrolls nothing: it only remembers where it was told to.
	Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, writable: true, value: 0 });
	// An address changed without loading a page changes the address, and nothing else.
	goto.mockImplementation(async (url) => history.replaceState(null, '', url));
	history.replaceState(null, '', '/staff/events/e1');
	Object.assign(onlineState, { online: true, copyTakenAt: null });
	forgetEventView();
	eventView.of = '';
});
afterEach(() => {
	flushSync(closeSpotForm);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the meal that Arrivées opens on', () => {
	it('is dinner once lunch is over, lunch while it is served', () => {
		const { unmount } = draw();
		expect(pressed('Dîner')).toBe(true);
		unmount();

		atLunch();
		draw();
		expect(pressed('Déjeuner')).toBe(true);
	});
});

describe('the address', () => {
	it('says the tab, the meal and the hour on screen', async () => {
		atLunch();
		draw();
		expect(address()).toEqual({ onglet: 'arrivees' });

		await tap('Dîner');
		expect(address()).toEqual({ onglet: 'arrivees', service: 'diner' });
		await tap(/^21 h 15/);
		expect(address()).toEqual({ onglet: 'arrivees', service: 'diner', heure: '21h15' });
		await tap('Aujourd\'hui');
		expect(address()).toEqual({ onglet: 'aujourdhui', service: 'diner', heure: '21h15' });
		await tap('Arrivées');
		expect(address()).toEqual({ onglet: 'arrivees', service: 'diner', heure: '21h15' });
		expect(pressed('Dîner')).toBe(true);
		expect(pressed(/^21 h 15/)).toBe(true);
	});

	it('keeps the meal chosen on Cuisine, and drops an hour of the other meal', async () => {
		atLunch();
		draw();
		await tap(/^13 h 00/);
		expect(address()).toEqual({ onglet: 'arrivees', service: 'dejeuner', heure: '13h00' });
		await tap(/^Cuisine/);
		await tap('Dîner');
		expect(address()).toEqual({ onglet: 'cuisine', service: 'diner' });
		await tap('Arrivées');
		expect(pressed('Dîner')).toBe(true);
	});
});

describe('a tab left and found again', () => {
	it('has its search and its place, by tap or by swipe', async () => {
		draw();
		await tap(/^21 h 15/);
		await fireEvent.input(search(), { target: { value: 'Greta' } });
		scrollTo(2000);

		// A swipe to the next tab, as a finger does it by accident.
		const panel = screen.getByRole('region', { name: 'Arrivées' });
		await fireEvent.touchStart(panel, { touches: [{ clientX: 300, clientY: 100 }] });
		await fireEvent.touchEnd(panel, { changedTouches: [{ clientX: 100, clientY: 100 }] });
		await vi.advanceTimersByTimeAsync(0);
		expect(address().onglet).toBe('aujourdhui');
		// A tab not seen yet starts at its top.
		expect(scrolled()).toBe(0);

		await tap('Arrivées');
		expect(scrolled()).toBe(2000);
		expect(search().value).toBe('Greta');
		await tap('Tout afficher');
		expect(pressed(/^21 h 15/)).toBe(true);
	});

	const leftWithSearch = async () => {
		const first = draw();
		await tap('Déjeuner');
		await fireEvent.input(search(), { target: { value: 'Greta' } });
		scrollTo(800);
		return first;
	};
	const comeBack = async () => {
		scrollTo(0);
		draw();
		await vi.advanceTimersByTimeAsync(0);
	};

	it('has them after a reload', async () => {
		const first = await leftWithSearch();
		await fireEvent(window, new Event('pagehide'));
		first.unmount();
		// A reload starts again from nothing.
		eventView.of = '';
		eventView.query = '';
		eventView.places = {};

		await comeBack();
		expect(pressed('Déjeuner')).toBe(true);
		expect(search().value).toBe('Greta');
		expect(scrolled()).toBe(800);
	});

	it('has them after a Back from another page', async () => {
		const first = await leftWithSearch();
		leaveFor('/staff/taches');
		first.unmount();
		arriveFrom('/staff/taches', 'popstate');

		await comeBack();
		expect(search().value).toBe('Greta');
		expect(scrolled()).toBe(800);
		// The page is followed again: the next tab is written.
		await tap('Aujourd\'hui');
		expect(address().onglet).toBe('aujourdhui');
		// The name searched for never goes into the address.
		expect(location.href).not.toContain('Greta');
	});

	it('starts clean when the event is opened anew from another page', async () => {
		const first = await leftWithSearch();
		leaveFor('/staff');
		first.unmount();
		history.replaceState(null, '', '/staff/events/e1');
		arriveFrom('/staff', 'goto');

		await comeBack();
		expect(search().value).toBe('');
		expect(scrolled()).toBe(0);
		expect(pressed('Dîner')).toBe(true);
	});

	it('loses the search when the Day changes', async () => {
		const { rerender } = draw();
		await fireEvent.input(search(), { target: { value: 'Greta' } });
		await rerender({ component: EventPage as never, data: pageData('2026-12-27') });
		expect(search().value).toBe('');
	});
});

describe('the page read again', () => {
	it('keeps what is typed and where the list is, and says when it was read', async () => {
		const { rerender } = draw();
		expect(screen.getByText('À jour à 19 h 42')).toBeInTheDocument();
		await fireEvent.input(search(), { target: { value: 'Greta' } });
		scrollTo(500);
		const field = search();

		await rerender({ component: EventPage as never, data: pageData('2026-12-26', '2026-12-26T18:43:00.000Z') });
		expect(screen.getByText('À jour à 19 h 43')).toBeInTheDocument();
		expect(search()).toBe(field);
		expect(field.value).toBe('Greta');
		expect(scrolled()).toBe(500);
	});

	it('does not take the phone’s copy of the day again', async () => {
		const { rerender } = draw();
		await vi.advanceTimersByTimeAsync(1000);
		await rerender({ component: EventPage as never, data: pageData() });
		await vi.advanceTimersByTimeAsync(1000);
		expect(server.mock.calls.filter(([url]) => String(url).endsWith('/snapshot'))).toHaveLength(1);
	});
});

describe('the walk-in and the invitation on the spot', () => {
	const offered = async (kind: 'walk_in' | 'comp' = 'walk_in') => {
		flushSync(() => openSpotForm(kind));
		await vi.advanceTimersByTimeAsync(0);
		const select = screen.getByLabelText('Séance') as HTMLSelectElement;
		const chosen = select.value;
		flushSync(closeSpotForm);
		await vi.advanceTimersByTimeAsync(0);
		return chosen;
	};

	it('open on the meal and the hour on screen', async () => {
		atLunch();
		draw();
		expect(await offered()).toBe('l13');
		await tap('Dîner');
		expect(await offered()).toBe('d19');
		await tap(/^21 h 15/);
		expect(await offered('comp')).toBe('d21');
		await tap(/^Cuisine/);
		expect(await offered()).toBe('d19');
	});
});

describe('the figures of Aujourd’hui', () => {
	const totals = (walkIns: number, comps: number) => ({
		booked: 55,
		arrived: 14,
		stillToCome: 41,
		noShows: 0,
		walkIns: { parties: walkIns ? 2 : 0, guests: walkIns },
		comps: { parties: comps ? 2 : 0, guests: comps },
	});
	const full = { id: 'd19', startTime: '2026-12-26T18:00:00Z', endTime: '2026-12-26T19:30:00Z', ended: false, totalCapacity: 52, seatsLeft: -3, ...totals(4, 6) };

	it('count everyone expected, say where they come from, and when there are too many', () => {
		render(Aujourdhui, {
			attendance: { date: '2026-12-26', services: [{ kind: 'dinner', seatings: [full], totals: totals(1, 0) }], totals: totals(4, 6) },
			timeZone: 'Europe/Paris',
		});
		const totalsOf = (name: string) => screen.getByRole('region', { name });
		expect(totalsOf('Totaux du jour')).toHaveTextContent('Attendus 55, dont 4 walk-ins et 6 invitations · Arrivés 14 · À venir 41');
		expect(totalsOf('Dîner : totaux')).toHaveTextContent('Attendus 55, dont 1 walk-in · Arrivés 14 · À venir 41');
		expect(screen.getByText('3 personnes de trop')).toBeInTheDocument();
	});
});

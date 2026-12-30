/** The page of an Event created as « Il a déjà eu lieu »: three tabs, nothing for sale, one calendar for the Days and their Menus. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import WithToasts from './WithToasts.svelte';

const menu = (id: string, nameFr: string) => ({ id, nameFr, nameEn: nameFr, courses: [], noteFr: '', noteEn: '' });
const DATES = ['2026-03-10', '2026-03-11', '2026-03-12'];
const past = (dates: string[], more: object = {}) => ({
	event: { id: 'past', titleFr: 'Dîner d’hiver', visibility: 'draft', timeZone: 'Europe/Paris', media: [], alreadyHeld: true, ...more },
	days: dates.map((date) => ({ date, kinds: ['dinner'] })),
	schedule: dates.map((date) => ({
		serviceId: `dinner-${date}`,
		date,
		kind: 'dinner',
		defaultDurationMinutes: 120,
		seatings: [{ id: `s-${date}`, start: '19:30', end: '21:30', titleEn: null, titleFr: null, descriptionEn: null, descriptionFr: null, totalCapacity: null, availableCapacity: null, heldSeats: 0, capacityOverridden: false, published: true, allowWaitlist: false, badgeType: 'none', reservationCount: 0 }],
	})),
	pricing: {
		menus: [menu('winter', 'Menu d’hiver'), menu('fish', 'Menu de la mer')],
		drinkCards: [],
		services: dates.map((date) => ({ serviceId: `dinner-${date}`, date, kind: 'dinner', menuId: 'winter', drinkCardId: null, priceAmount: null, seatingCount: 1, legacySeatings: [] })),
		currency: 'EUR',
		currencyLocked: false,
		deposit: { type: 'percent', value: 100 },
		refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] },
	},
	reservations: [],
	promoCodes: [],
	hasReservations: false,
	lastSeatingStart: dates.length ? `${dates.at(-1)}T18:30:00Z` : null,
});

const open = (data: unknown) => render(WithToasts, { component: EventPage, data, form: null } as never);
const calendar = () => within(document.getElementById('panel-dates-seances')!);
const day = (name: RegExp) => calendar().getByRole('button', { name });
const posted = (name: string) => JSON.parse(document.querySelector<HTMLInputElement>(`[name="${name}"]`)!.value);
const menusSent = () => Object.fromEntries(posted('pricing').services.map((s: { serviceId: string; menuKey: string | null }) => [s.serviceId, s.menuKey]));

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-20T12:00:00Z') });
	vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
	vi.stubGlobal('matchMedia', () => ({ matches: false }));
	Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
	cleanup();
	location.hash = '';
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the page of a past Event', () => {
	it('has three tabs and asks nothing about a sale, even before any date', () => {
		open(past([]));
		const tabs = within(screen.getByRole('tablist', { name: 'Sections de l’événement' })).getAllByRole('tab');
		expect(tabs.map((tab) => tab.textContent!.replace(/\(.*\)/, '').trim())).toEqual(['Textes', 'Dates et menus', 'Photos']);
		for (const name of ['titleFr', 'venueNameFr', 'cityFr', 'recapFr', 'eventPhotoIds', 'internalNotes', 'collaborators']) {
			expect(document.querySelector(`[name="${name}"]`), name).not.toBeNull();
		}
		for (const name of ['practicalInfoFr', 'thankYouEnabled', 'admissionInfoFr', 'timings', 'staffBrief', 'subtitleFr']) {
			expect(document.querySelector(`[name="${name}"]`), name).toBeNull();
		}
		expect(screen.queryByText('En vente')).toBeNull();
		expect(screen.queryByText('Places par séance')).toBeNull();
		expect(screen.queryByText(/Prix par personne/)).toBeNull();
	});

	it('gives every Day its Menu from the calendar, and one Day another', async () => {
		location.hash = '#dates';
		open(past(DATES));
		await fireEvent.click(calendar().getByRole('tab', { name: /^Dîner/ }));
		const list = () => calendar().getByLabelText<HTMLSelectElement>(/^Menu/);
		expect(list()).toHaveValue('winter');

		await fireEvent.click(day(/^mercredi 11 mars/));
		await fireEvent.change(list(), { target: { value: 'fish' } });
		expect(menusSent()).toEqual({ 'dinner-2026-03-10': 'winter', 'dinner-2026-03-11': 'fish', 'dinner-2026-03-12': 'winter' });
		expect(day(/^mercredi 11 mars/)).toHaveAccessibleName(/exception/);

		// The usual Menu changes: the exception stays.
		await fireEvent.click(day(/^mercredi 11 mars/));
		await fireEvent.change(list(), { target: { value: '' } });
		expect(menusSent()).toEqual({ 'dinner-2026-03-10': null, 'dinner-2026-03-11': 'fish', 'dinner-2026-03-12': null });
	});

	it('offers the usual Menu to a new Day, and takes no date to come', async () => {
		location.hash = '#dates';
		open(past(DATES));
		await fireEvent.click(day(/^vendredi 13 mars/));
		await waitFor(() => expect(posted('pricing').services).toHaveLength(4));
		expect(posted('pricing').services.map((s: { menuKey: string }) => s.menuKey)).toEqual(['winter', 'winter', 'winter', 'winter']);

		await fireEvent.click(day(/^samedi 21 mars/));
		expect(posted('days')).toHaveLength(4);
		expect(day(/^samedi 21 mars/)).toHaveAttribute('aria-disabled', 'true');
	});

	it('opens the tab a part is in, from the address', async () => {
		location.hash = '#dates-seances';
		open(past([]));
		const tab = (name: RegExp) => screen.getByRole('tab', { name });
		await waitFor(() => expect(tab(/^Dates et menus/)).toHaveAttribute('aria-selected', 'true'));
		expect(document.getElementById('panel-photos')).not.toBeVisible();
		await fireEvent.click(tab(/^Photos/));
		expect(document.getElementById('panel-photos')).toBeVisible();
		expect(document.getElementById('panel-dates')).not.toBeVisible();
	});

	it('marks the Recap on « Textes », not on « Photos »', async () => {
		open(past(DATES));
		const tab = (name: RegExp) => screen.getByRole('tab', { name });
		const recap = document.querySelector('[name="recapFr"]')!;
		await fireEvent.focusIn(recap);
		await fireEvent.input(recap, { target: { value: 'Une longue table.' } });
		await waitFor(() => expect(tab(/^Textes/)).toHaveAccessibleName(/modifications non enregistrées/));
		expect(tab(/^Photos/)).not.toHaveAccessibleName(/modifications non enregistrées/);
	});

	it('keeps the usual tabs for an Event that has taken a Reservation', () => {
		open({ ...past(DATES), hasReservations: true });
		expect(screen.getByRole('tablist', { name: 'Sections de l’événement' })).toBeVisible();
	});

	it('writes the Menu of each Day in it, and lists what every Day served', async () => {
		location.hash = '#dates';
		open(past(DATES));
		expect(day(/^mardi 10 mars/)).toHaveTextContent('Hiver');
		const served = () => calendar().getAllByRole('listitem').map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
		expect(served()).toEqual(DATES.map((_, i) => `${['mar.', 'mer.', 'jeu.'][i]} ${10 + i} mars Dîner 19 h 30, Menu d’hiver`));
		await fireEvent.click(day(/^mercredi 11 mars/));
		await fireEvent.change(within(document.querySelector('#panel-dates-seances aside')!).getByLabelText(/^Menu/), { target: { value: 'fish' } });
		expect(day(/^mercredi 11 mars/)).toHaveTextContent('La mer');
		expect(served()[1]).toBe('mer. 11 mars Dîner 19 h 30, Menu de la mer Exception');
	});

	it('opens a Day in a sheet on a phone, and goes from one Day to the next', async () => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		location.hash = '#dates';
		open(past(DATES));
		await fireEvent.click(within(calendar().getAllByRole('listitem')[0]).getByRole('button'));
		const sheet = await screen.findByRole('dialog', { name: 'Déjeuner et dîner de ce jour' });
		const title = () => within(sheet).getByRole('heading', { level: 2 }).textContent!.trim();
		expect(title()).toBe('mardi 10 mars');
		expect(within(sheet).getByText('Suit le programme type')).toBeInTheDocument();
		expect(within(sheet).getByRole('button', { name: 'Jour précédent' })).toBeDisabled();
		await fireEvent.click(within(sheet).getByRole('button', { name: 'Jour suivant' }));
		expect(title()).toBe('mercredi 11 mars');
		await fireEvent.change(within(sheet).getByLabelText(/^Menu/), { target: { value: 'fish' } });
		expect(within(sheet).getByText('Exception au programme type')).toBeInTheDocument();
		expect(menusSent()).toEqual({ 'dinner-2026-03-10': 'winter', 'dinner-2026-03-11': 'fish', 'dinner-2026-03-12': 'winter' });
		await fireEvent.click(within(sheet).getByRole('button', { name: 'Terminé' }));
		await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Déjeuner et dîner de ce jour' })).toBeNull());
		// Out of sight, it leaves no Day chosen on the calendar.
		await waitFor(() => expect(calendar().queryByRole('button', { pressed: true, name: /mars/ })).toBeNull());
	});

	it('shows beside the title the photo that opens its page of the site', () => {
		const photo = (id: string, isCover: boolean) => ({ id, url: `/media/${id}.jpg`, type: 'image', role: 'event_photo', isCover, altFr: '', altEn: '' });
		const { unmount } = open(past(DATES, { media: [photo('table', false), photo('salle', true), { ...photo('affiche', false), role: 'visual' }] }));
		const title = screen.getByRole('heading', { level: 1, name: 'Dîner d’hiver' });
		expect(title.previousElementSibling).toHaveAttribute('src', '/media/salle.jpg');
		// On a phone the line is for the title: the photos are in their tab.
		expect(title.previousElementSibling).toHaveClass('max-lg:hidden');
		unmount();
		open(past(DATES));
		expect(screen.getByRole('heading', { level: 1, name: 'Dîner d’hiver' }).previousElementSibling!.querySelector('img')).toBeNull();
	});
});

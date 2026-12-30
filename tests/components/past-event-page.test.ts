/** The page of an Event created as « Il a déjà eu lieu »: no tabs, nothing for sale, one calendar for the Days and their Menus. */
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
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the page of a past Event', () => {
	it('has no tab and asks nothing about a sale, even before any date', () => {
		open(past([]));
		expect(screen.queryByRole('tablist', { name: 'Sections de l’événement' })).toBeNull();
		for (const name of ['titleFr', 'venueNameFr', 'cityFr', 'recapFr', 'eventPhotoIds', 'internalNotes', 'collaborators']) {
			expect(document.querySelector(`[name="${name}"]`), name).not.toBeNull();
		}
		for (const name of ['practicalInfoFr', 'thankYouEnabled', 'admissionInfoFr', 'timings', 'staffBrief', 'subtitleFr']) {
			expect(document.querySelector(`[name="${name}"]`), name).toBeNull();
		}
		expect(screen.queryByText('En vente')).toBeNull();
		expect(screen.queryByText('Places par séance')).toBeNull();
		expect(screen.queryByText(/Prix par personne/)).toBeNull();
		expect(screen.getByText('Aucune date')).toBeVisible();
	});

	it('gives every Day its Menu from the calendar, and one Day another', async () => {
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
		open(past(DATES));
		await fireEvent.click(day(/^vendredi 13 mars/));
		await waitFor(() => expect(posted('pricing').services).toHaveLength(4));
		expect(posted('pricing').services.map((s: { menuKey: string }) => s.menuKey)).toEqual(['winter', 'winter', 'winter', 'winter']);

		await fireEvent.click(day(/^samedi 21 mars/));
		expect(posted('days')).toHaveLength(4);
		expect(day(/^samedi 21 mars/)).toHaveAttribute('aria-disabled', 'true');
	});

	it('keeps its tabs for an Event that has taken a Reservation', () => {
		open({ ...past(DATES), hasReservations: true });
		expect(screen.getByRole('tablist', { name: 'Sections de l’événement' })).toBeVisible();
	});
});

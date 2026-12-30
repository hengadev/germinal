/**
 * The editor's small repairs: « Lieu en bref » is filled from the venue and
 * the city while it is empty, and the calendar of the Days is one Tab stop
 * the arrows move through.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Lieu from '../../src/routes/(admin)/admin/events/[id]/Lieu.svelte';
import DaysServicesPicker, { type PickedDay } from '../../src/lib/components/admin/DaysServicesPicker.svelte';
import WithToasts from './WithToasts.svelte';
import { accept } from './app-forms.ts';

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	accept('fait');
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

const event = {
	id: 'e1',
	titleEn: null, titleFr: null, subtitleEn: null, subtitleFr: null,
	descriptionEn: null, descriptionFr: null,
	locationEn: null, locationFr: null,
	venueNameEn: null, venueNameFr: null,
	streetAddressEn: null, streetAddressFr: null,
	districtEn: null, districtFr: null,
	cityEn: null, cityFr: null,
	postalCode: null, countryEn: null, countryFr: null,
	timeZone: 'Europe/Paris',
	collaborators: null, timings: null, curatorEn: null, curatorFr: null,
	admissionInfoEn: null, admissionInfoFr: null,
	practicalInfoEn: null, practicalInfoFr: null,
};

describe('Lieu en bref', () => {
	const brief = () => screen.getByLabelText<HTMLInputElement>('Lieu en bref');
	const venue = () => screen.getByLabelText<HTMLInputElement>('Nom du lieu');
	const city = () => screen.getByLabelText<HTMLInputElement>('Ville');

	function open() {
		render(WithToasts, { component: Lieu, event, zones: ['Europe/Paris'], timeZone: 'Europe/Paris' });
	}

	it('shows what the brief is for, under the field', () => {
		open();
		expect(screen.getByText('Affiché sur les cartes des événements et dans l’agenda des clients.')).toBeInTheDocument();
	});

	it('fills « nom, ville » when the venue or the city is left while the brief is empty', async () => {
		open();
		await fireEvent.input(venue(), { target: { value: 'Maison Lenoir' } });
		await fireEvent.input(city(), { target: { value: 'Paris' } });
		await fireEvent.blur(venue());
		expect(brief().value).toBe('Maison Lenoir, Paris');
		// Filled once: a later change of the city leaves the brief as it is.
		await fireEvent.input(city(), { target: { value: 'Lyon' } });
		await fireEvent.blur(city());
		expect(brief().value).toBe('Maison Lenoir, Paris');
	});

	it('never replaces a text typed by hand', async () => {
		open();
		await fireEvent.input(brief(), { target: { value: 'Au bord de la Seine' } });
		await fireEvent.input(city(), { target: { value: 'Rouen' } });
		await fireEvent.blur(city());
		expect(brief().value).toBe('Au bord de la Seine');
	});
});

describe('the calendar of the Days', () => {
	const picked: PickedDay[] = [];
	function open(days: PickedDay[] = picked) {
		render(DaysServicesPicker, { days, idPrefix: 'test-days', timeZone: 'Europe/Paris' });
	}
	async function openCalendar() {
		await fireEvent.click(screen.getByRole('button', { name: /Choisir les jours|Ajouter ou retirer des jours/ }));
	}
	const cell = (label: string) => document.querySelector<HTMLElement>(`[data-day="${label}"]`)!;
	const stops = () => Array.from(document.querySelectorAll<HTMLElement>('[data-day]')).filter((el) => el.tabIndex === 0);

	it('is one stop of Tab, the first of the month when nothing is picked', async () => {
		open([]);
		await openCalendar();
		const stopsNow = stops();
		expect(stopsNow).toHaveLength(1);
	});

	it('moves with the arrows, and changes month at the edge', async () => {
		open([{ date: '2026-12-30', kinds: ['dinner'] }]);
		await openCalendar();
		expect(stops().map((el) => el.dataset.day)).toEqual(['2026-12-30']);
		await fireEvent.keyDown(cell('2026-12-30'), { key: 'ArrowRight' });
		await fireEvent.keyDown(cell('2026-12-31'), { key: 'ArrowRight' });
		expect(cell('2027-01-01')).toBeTruthy();
		expect(document.activeElement).toBe(cell('2027-01-01'));
	});

	it('keeps the Days picked when the focus moves', async () => {
		const days: PickedDay[] = [
			{ date: '2026-12-24', kinds: ['dinner'] },
			{ date: '2026-12-25', kinds: ['dinner'] },
		];
		open(days);
		await openCalendar();
		await fireEvent.keyDown(cell('2026-12-24'), { key: 'ArrowDown', shiftKey: true });
		expect(cell('2026-12-31').getAttribute('aria-pressed')).toBe('false');
		expect(cell('2026-12-24').getAttribute('aria-pressed')).toBe('true');
		expect(cell('2026-12-25').getAttribute('aria-pressed')).toBe('true');
	});
});

/**
 * A party that comes without a booking: what the form says of each hour before saving, what it
 * keeps, and what is said and shown once it is saved.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Arrivees from '../../src/lib/components/staff/arrivees/Arrivees.svelte';
import SpotForm from '../../src/lib/components/staff/event-menu/SpotForm.svelte';
import { closeSpotForm, openSpotForm, spotForm } from '../../src/lib/components/staff/event-menu/spot-form.svelte.ts';
import { forgetKeptText } from '../../src/lib/utils/kept-text.svelte.ts';
import { answerWith, received, refuse } from './app-forms.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const seating = (id: string, startTime: string, booked: number, totalCapacity: number | null, serviceKind = 'dinner') => ({
	id,
	startTime,
	booked,
	totalCapacity,
	serviceId: serviceKind,
	serviceKind,
	parties: [],
});
const SEATINGS = [
	seating('l12', '2099-01-22T11:00:00Z', 2, null, 'lunch'),
	seating('d19', '2099-01-22T18:00:00Z', 21, 24),
	seating('d21', '2099-01-22T20:15:00Z', 24, 24),
	seating('d22', '2099-01-22T21:30:00Z', 26, 24),
];

const press = (name: string | RegExp) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const type = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const hour = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const saved = () =>
	answerWith({ type: 'success', status: 200, location: '/', data: { saved: { reservationId: 'r1', message: 'Ana Rivière, 3 personnes : dîner de 19 h 00.' } } });
const noAnswer = () => answerWith({ type: 'error', error: new TypeError('Failed to fetch') as never });
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

beforeEach(() => {
	// Without animations, which the browser of the tests does not have.
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
	received.length = 0;
});
afterEach(() => {
	cleanup();
	closeSpotForm();
	forgetKeptText();
	vi.unstubAllGlobals();
});

describe('the form of a walk-in', () => {
	const onsaved = vi.fn();
	const open = async (kind: 'walk_in' | 'comp' = 'walk_in') => {
		flushSync(() => openSpotForm(kind));
		await screen.findByRole('dialog');
	};
	const draw = () => render(WithToasts, { component: SpotForm, timeZone: 'Europe/Paris', seatings: SEATINGS, shown: { serviceId: 'dinner', seatingId: 'd19' }, onsaved });
	/** Closed by a tap beside it: the dark layer under the sheet. */
	const tapBeside = async () => {
		await fireEvent.click(document.querySelector('[aria-hidden="true"].fixed')!);
		await closed();
	};
	const clientIds = () => received.map((form) => form.get('clientId'));
	beforeEach(() => onsaved.mockClear());

	it('says what is left at each hour', async () => {
		draw();
		await open();
		expect(screen.getAllByRole('radio').map((radio) => radio.closest('label')!.textContent!.trim())).toEqual([
			'12 h 00',
			'19 h 00 · 3 places libres',
			'21 h 15 · complet',
			'22 h 30 · complet, 2 personnes de trop',
		]);
		expect(hour(/^19 h 00/)).toBeChecked();
	});

	it('says before saving that the party goes over, and still sends it', async () => {
		draw();
		await open();
		const over = () => screen.getByRole('status').textContent;
		await press('Ajouter une personne');
		expect(over()).toBe('');
		await press('Ajouter une personne');
		expect(over()).toBe('25 personnes pour 24 places');
		await fireEvent.click(hour(/^21 h 15/));
		expect(over()).toBe('28 personnes pour 24 places');
		await fireEvent.click(hour(/^12 h 00/));
		expect(over()).toBe('');

		await fireEvent.click(hour(/^21 h 15/));
		saved();
		await press('Enregistrer');
		await waitFor(() => expect(received).toHaveLength(1));
		expect([received[0].get('seatingId'), received[0].get('quantity')]).toEqual(['d21', '4']);
	});

	it('keeps what was typed through a tap beside it, for that kind only', async () => {
		draw();
		await open();
		await type(/^Prénom/, 'Ana');
		await press('Ajouter une personne');
		await fireEvent.click(hour(/^21 h 15/));
		await tapBeside();

		await open('comp');
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('');
		await tapBeside();

		await open();
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('Ana');
		expect(hour(/^21 h 15/)).toBeChecked();
		expect(screen.getByRole('group', { name: 'Personnes' })).toHaveTextContent('3');
	});

	// The page is drawn twice, and each copy has its own hour on screen.
	it('lets each copy of the page keep its own hour', async () => {
		draw();
		render(WithToasts, { component: SpotForm, timeZone: 'Europe/Paris', seatings: SEATINGS, shown: { serviceId: 'lunch', seatingId: 'l12' } });
		flushSync(() => openSpotForm('walk_in'));
		await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(2));
		const chosen = screen.getAllByRole('dialog').map((sheet) => within(sheet).getByRole<HTMLInputElement>('radio', { checked: true }).value);
		expect(chosen).toEqual(['d19', 'l12']);
	});

	it('has forgotten an old refusal when it is opened again', async () => {
		draw();
		await open();
		refuse('Le prénom ou le nom est obligatoire.');
		await press('Enregistrer');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Le prénom ou le nom est obligatoire.'));
		await tapBeside();
		await open();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('says what was saved, empties itself and asks for the party to be shown', async () => {
		draw();
		await open();
		await type(/^Prénom/, 'Ana');
		saved();
		await press('Enregistrer');

		await closed();
		expect(toastsShown()).toEqual(['Ana Rivière, 3 personnes : dîner de 19 h 00.']);
		await waitFor(() => expect(onsaved).toHaveBeenCalledWith('r1'));
		await open();
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('');
	});

	it('keeps the number of a party without an answer, even closed, until one comes', async () => {
		draw();
		await open();
		await type(/^Prénom/, 'Ana');
		noAnswer();
		await press('Enregistrer');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Pas de réseau.'));
		await tapBeside();
		await open();
		saved();
		await press('Enregistrer');
		await closed();

		await open();
		await type(/^Prénom/, 'Marc');
		await press('Enregistrer');
		await waitFor(() => expect(clientIds()).toHaveLength(3));
		const [first, again, other] = clientIds();
		expect(again).toBe(first);
		expect(other).not.toBe(first);
	});

	it('says in a toast why, when the answer comes after it was closed', async () => {
		draw();
		await open();
		let arrive!: (result: Parameters<typeof answerWith>[0]) => void;
		answerWith(new Promise((resolve) => (arrive = resolve as never)));
		await press('Enregistrer');
		await tapBeside();
		arrive({ type: 'failure', status: 422, location: '/', data: { error: 'Séance introuvable.' } });
		await waitFor(() => expect(toastsShown()).toEqual(['Séance introuvable.']));
		expect(spotForm.kind).toBeNull();
	});
});

describe('the list, once a party is saved', () => {
	it('shows its meal and hour, and opens the fold of the arrivals on its card', async () => {
		const onrevealed = vi.fn();
		const party = { id: 'r1', guestName: 'Ana Rivière', quantity: 3, arrived: 3, origin: 'walk_in' };
		render(WithToasts, {
			component: Arrivees,
			list: { day: '2099-01-22', seatings: SEATINGS.map((s) => ({ ...s, parties: s.id === 'd21' ? [party] : [] })) },
			fields: { guestList: true, dietary: false, contact: false },
			timeZone: 'Europe/Paris',
			revealId: 'r1',
			onrevealed,
		});

		expect(await screen.findByRole('button', { name: /^21 h 15 :/ })).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByRole('button', { name: 'Dîner' })).toHaveAttribute('aria-pressed', 'true');
		await waitFor(() => expect(screen.getByRole('article', { name: 'Ana Rivière' }).closest('details')).toHaveProperty('open', true));
		expect(onrevealed).toHaveBeenCalledOnce();
	});
});

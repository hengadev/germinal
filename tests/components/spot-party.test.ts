/**
 * A party that comes without a booking: what the form says of each hour before saving, what it
 * keeps, what is said once it is saved, and the removal of one added by mistake.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Arrivees from '../../src/lib/components/staff/arrivees/Arrivees.svelte';
import PartyCard from '../../src/lib/components/staff/arrivees/PartyCard.svelte';
import RemovePartySheet from '../../src/lib/components/staff/arrivees/RemovePartySheet.svelte';
import { closeRemoveParty, removePartyForm } from '../../src/lib/components/staff/arrivees/remove-party.svelte.ts';
import SpotForm from '../../src/lib/components/staff/event-menu/SpotForm.svelte';
import { closeSpotForm, openSpotForm, spotForm } from '../../src/lib/components/staff/event-menu/spot-form.svelte.ts';
import { eventView } from '../../src/lib/staff/event-view.svelte.ts';
import { forgetKeptText } from '../../src/lib/utils/kept-text.svelte.ts';
import { answerWith, received, refuse, update } from './app-forms.ts';
import { goto } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/offline/snapshot-store.ts', async (original) => ({
	...(await original<object>()),
	refreshSnapshot: vi.fn(),
}));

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
	Element.prototype.getAnimations = () => [];
	vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));
	received.length = 0;
	update.mockClear();
});
afterEach(() => {
	cleanup();
	closeSpotForm();
	closeRemoveParty();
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
		expect(screen.getAllByRole('radio').map((radio) => radio.closest('label')!.textContent!.trim().replaceAll('\u00a0', ' '))).toEqual([
			'12 h 00',
			'19 h 00 · 3 places libres',
			'21 h 15 · complet',
			'22 h 30 · complet, 2 personnes de trop',
		]);
		expect(hour(/^19\sh\s00/)).toBeChecked();
	});

	it('says before saving that the party goes over, and still sends it', async () => {
		draw();
		await open();
		const over = () => screen.getByRole('status').textContent;
		await press('Ajouter une personne');
		expect(over()).toBe('');
		await press('Ajouter une personne');
		expect(over()).toBe('25 personnes pour 24 places');
		await fireEvent.click(hour(/^21\sh\s15/));
		expect(over()).toBe('28 personnes pour 24 places');
		await fireEvent.click(hour(/^12\sh\s00/));
		expect(over()).toBe('');

		await fireEvent.click(hour(/^21\sh\s15/));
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
		await fireEvent.click(hour(/^21\sh\s15/));
		await tapBeside();

		await open('comp');
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('');
		await tapBeside();

		await open();
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('Ana');
		expect(hour(/^21\sh\s15/)).toBeChecked();
		expect(screen.getByRole('group', { name: 'Personnes' })).toHaveTextContent('3');
	});

	it.each([
		['dinner', 'd19'],
		['lunch', 'l12'],
	])('starts from the hour on screen, at %s', async (serviceId, seatingId) => {
		render(WithToasts, { component: SpotForm, timeZone: 'Europe/Paris', seatings: SEATINGS, shown: { serviceId, seatingId } });
		await open();
		expect(screen.getByRole<HTMLInputElement>('radio', { checked: true }).value).toBe(seatingId);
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

describe('« Annuler l’arrivée » on a party added on the spot', () => {
	/** The line of the party, opened on its name. */
	const card = (party: object, permissions: object = {}) => {
		render(WithToasts, {
			component: PartyCard,
			party: { id: 'r1', guestName: 'Ana Rivière', quantity: 3, arrived: 3, origin: 'walk_in', currency: 'EUR', ...party },
			fields: { guestList: true, dietary: false, contact: false },
			timeZone: 'Europe/Paris',
			seating: SEATINGS[1],
			moveTargets: [SEATINGS[2]],
			...permissions,
		});
		flushSync(() => screen.getByRole('button', { name: 'Ana Rivière' }).click());
	};
	const porte = { canCheckIn: true, canMove: true };
	async function inMenu() {
		await fireEvent.keyDown(screen.getByRole('button', { name: 'Actions pour Ana Rivière' }), { key: 'Enter' });
		return (await screen.findAllByRole('menuitem')).map((item) => item.textContent!.trim());
	}

	it('gives whoever added it two actions, on that card only', async () => {
		card({ removable: true }, porte);
		expect(await inMenu()).toEqual(['Déplacer', 'Annuler l’arrivée']);
		cleanup();
		card({}, porte);
		expect(screen.queryByRole('button', { name: 'Actions pour Ana Rivière' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Annuler l’arrivée' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Déplacer Ana Rivière' })).toBeVisible();
	});

	it('asks one question before removing it', async () => {
		card({ removable: true }, { canCorrect: true });
		await fireEvent.click(screen.getByRole('button', { name: 'Annuler l’arrivée' }));
		expect(removePartyForm.target).toEqual({ reservationId: 'r1', guestName: 'Ana Rivière', quantity: 3 });
		expect(received).toEqual([]);
	});

	it('still takes back the arrival of a party that is not all in', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => Response.json({ type: 'failure', status: 422, data: '[{}]' })));
		card({ removable: true, arrived: 2 }, { canCorrect: true });
		await fireEvent.click(screen.getByRole('button', { name: 'Annuler l’arrivée' }));
		expect(removePartyForm.target).toBeNull();
	});

	const ask = async (quantity = 3) => {
		render(WithToasts, { component: RemovePartySheet });
		flushSync(() => (removePartyForm.target = { reservationId: 'r1', guestName: 'Ana Rivière', quantity }));
		await screen.findByRole('dialog');
	};

	it('says who and how many places, then what was done', async () => {
		await ask();
		expect(screen.getByRole('dialog', { name: 'Retirer Ana Rivière ?' })).toHaveTextContent('Les 3 places seront libérées.');
		answerWith({ type: 'success', status: 200, location: '/', data: { removed: { ok: true, guestName: 'Ana Rivière', message: 'Retiré : les 3 places sont libérées.' } } });
		await press('Retirer');
		await closed();
		expect(received[0].get('reservationId')).toBe('r1');
		expect(toastsShown()).toEqual(['Retiré : les 3 places sont libérées.']);
	});

	it('stays, with the reason, when it is refused', async () => {
		await ask(1);
		expect(screen.getByRole('dialog')).toHaveTextContent('La place sera libérée.');
		refuse('Annulez d’abord le règlement.');
		await press('Retirer');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Annulez d’abord le règlement.'));
		expect(toastsShown()).toEqual([]);
		expect(update).not.toHaveBeenCalled();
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

		expect(await screen.findByRole('button', { name: /^21\sh\s15 :/ })).toHaveAttribute('aria-pressed', 'true');
		expect(screen.getByRole('button', { name: 'Dîner' })).toHaveAttribute('aria-pressed', 'true');
		await waitFor(() => expect(screen.getByRole('article', { name: 'Ana Rivière' }).closest('details')).toHaveProperty('open', true));
		expect(onrevealed).toHaveBeenCalledOnce();
	});

	it.each([
		['turns « À régler » off for an invitation, which owes nothing', { origin: 'staff', isComp: true, balanceAmount: 0 }, 'false'],
		['keeps « À régler » on for a party that owes', { origin: 'walk_in', isComp: false, balanceAmount: 25500 }, 'true'],
		['has no « À régler » when nobody has anything to pay on site', { origin: 'staff', isComp: true, balanceAmount: 0 }, null],
	])('%s', async (_what, party, pressed) => {
		eventView.due = true;
		const ana = { id: 'r1', guestName: 'Ana Rivière', quantity: 3, arrived: 3, currency: 'EUR', balanceSettledAmount: 0, giftCardPaidAtDoor: 0, ...party };
		const owing = { ...ana, id: 'r2', guestName: 'Paul Martin', arrived: 0, origin: 'online', isComp: false, balanceAmount: 13000 };
		render(WithToasts, {
			component: Arrivees,
			list: { day: '2099-01-22', seatings: SEATINGS.map((s) => ({ ...s, parties: s.id === 'd21' ? [ana, ...(pressed === null ? [] : [owing])] : [] })) },
			fields: { guestList: true, dietary: false, contact: false },
			timeZone: 'Europe/Paris',
			canSettle: true,
			revealId: 'r1',
		});
		expect(await screen.findByRole('article', { name: 'Ana Rivière' })).toBeInTheDocument();
		const due = screen.queryByRole('button', { name: 'À régler' });
		if (pressed === null) expect(due).toBeNull();
		else expect(due).toHaveAttribute('aria-pressed', pressed);
		eventView.due = false;
	});

	it('leaves the address alone when the page is left at once', async () => {
		const { unmount } = render(WithToasts, {
			component: Arrivees,
			list: { day: '2099-01-22', seatings: SEATINGS.map((s) => ({ ...s, parties: s.id === 'd21' ? [{ id: 'r1', guestName: 'Ana Rivière', quantity: 3, arrived: 3, origin: 'walk_in' }] : [] })) },
			fields: { guestList: true, dietary: false, contact: false },
			timeZone: 'Europe/Paris',
			revealId: 'r1',
		});
		flushSync();
		unmount();
		goto.mockClear();
		await new Promise((later) => setTimeout(later, 20));
		expect(goto).not.toHaveBeenCalled();
	});
});

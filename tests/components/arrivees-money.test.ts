/**
 * The money still to collect in Arrivées: on the folded line of the parties
 * already in, and with « À régler » above the list.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Arrivees from '../../src/lib/components/staff/arrivees/Arrivees.svelte';
import { eventView, forgetEventView, keepEventView, openEventView } from '../../src/lib/staff/event-view.svelte.ts';
import { scanParty } from '../../src/lib/server/services/scan-party.ts';

const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

const party = (id: string, guestName: string, balanceAmount: number, changes: object = {}) => ({
	id, guestName, quantity: 2, balanceAmount, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, currency: 'EUR', isComp: false, arrived: 0, ...changes,
});
const IN = { arrived: 2, lastCheckInAt: new Date('2026-12-26T19:00:00Z') };
const seating = (id: string, kind: 'lunch' | 'dinner', from: string, parties: object[]) => ({
	id, serviceId: kind, serviceKind: kind, titleFr: null, titleEn: null, startTime: `2026-12-26T${from}:00.000Z`, endTime: '2026-12-26T23:00:00.000Z',
	booked: 0, totalCapacity: 20, availableCapacity: 10, bookingsClosed: false, parties,
});
const dinner = () => [
	seating('d19', 'dinner', '18:00', [
		party('a', 'Alice Fontaine', 25500, IN),
		party('b', 'Bruno Petit', 19500),
		party('c', 'Chloé Martin', 0),
		party('d', 'David Rivière', 17000, IN),
		party('e', 'Emma Roux', 17000, { ...IN, balanceSettledAmount: 17000, balanceSettledAt: new Date('2026-12-26T19:10:00Z') }),
	]),
];
const list = (seatings = dinner()) => ({ day: '2026-12-26', seatings });
const fields = { guestList: true, dietary: false, contact: false };
const draw = (props: object = {}) => render(Arrivees, { list: list(), fields, timeZone: 'Europe/Paris', canSettle: true, canCheckIn: true, ...props });
const redraw = (rerender: (props: never) => Promise<void>, seatings: ReturnType<typeof dinner>) =>
	rerender({ list: list(seatings), fields, timeZone: 'Europe/Paris', canSettle: true, canCheckIn: true } as never);

const filter = () => screen.getByRole('button', { name: 'À régler' });
/** The cards out in the open, not inside the folded line. */
const cards = () => screen.queryAllByRole('article').filter((card) => !card.closest('details')).map((card) => card.getAttribute('aria-label'));
const folded = () => plain(document.querySelector('summary')!);
const search = (text: string) => fireEvent.input(screen.getByRole('searchbox'), { target: { value: text } });

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	Element.prototype.getAnimations = () => [];
	forgetEventView();
	eventView.of = '';
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe('the folded line of the parties already in', () => {
	it('ends with what they still owe', () => {
		draw();
		expect(folded()).toBe('3 arrivées · 6 personnes · 425,00 € à encaisser');
	});

	it('stays as it is without money due', () => {
		draw({ list: list([seating('d19', 'dinner', '18:00', [party('c', 'Chloé Martin', 0, IN)])]) });
		expect(folded()).toBe('1 arrivée · 2 personnes · Chloé Martin');
	});

	it('counts what gift cards and the terminal already paid', () => {
		draw({ list: list([seating('d19', 'dinner', '18:00', [party('a', 'Alice Fontaine', 25500, { ...IN, giftCardPaidAtDoor: 5000, balanceSettledAmount: 500 })])]) });
		expect(folded()).toBe('1 arrivée · 2 personnes · 200,00 € à encaisser');
	});

	it('says no amount to whoever is not sent any', () => {
		draw({ list: list([seating('d19', 'dinner', '18:00', [{ id: 'a', guestName: 'Alice Fontaine', quantity: 2, arrived: 2 }])]), canSettle: false });
		expect(folded()).toBe('1 arrivée · 2 personnes · Alice Fontaine');
	});
});

describe('« À régler »', () => {
	it('is offered only to whoever may settle a Balance', () => {
		draw({ canSettle: false });
		expect(screen.queryByRole('button', { name: 'À régler' })).toBeNull();
	});

	// Paid online, nobody of the Day has anything to pay on site: nothing to filter.
	const online = () => [seating('d19', 'dinner', '18:00', [party('c', 'Chloé Martin', 0), party('f', 'Farid Benali', 0, IN)])];

	it('is not there when nobody had anything to pay on site, and shows with the first guest without a booking', async () => {
		const { rerender } = draw({ list: list(online()) });
		expect(screen.queryByRole('button', { name: 'À régler' })).toBeNull();
		expect(screen.queryByText(/à encaisser|Reste/)).toBeNull();
		expect(screen.queryByRole('button', { name: 'Marquer réglé' })).toBeNull();

		const seatings = online();
		seatings[0].parties.push(party('w', 'Walter Noir', 9000, { origin: 'walk_in' }));
		await redraw(rerender, seatings);
		expect(filter()).toBeVisible();
		const walkIn = screen.getByRole('article', { name: 'Walter Noir' });
		expect(plain(walkIn)).toContain('Reste à régler 90,00 €');
		await fireEvent.click(within(walkIn).getByRole('button', { name: 'Walter Noir' }));
		expect(within(walkIn).getByRole('button', { name: 'Marquer réglé' })).toBeVisible();
		const paidOnline = screen.getByRole('article', { name: 'Chloé Martin' });
		expect(plain(paidOnline)).not.toContain('€');
		await fireEvent.click(within(paidOnline).getByRole('button', { name: 'Chloé Martin' }));
		expect(within(paidOnline).queryByRole('button', { name: 'Marquer réglé' })).toBeNull();
	});

	it('stays once what there was to pay is settled', () => {
		draw({ list: list([seating('d19', 'dinner', '18:00', [party('w', 'Walter Noir', 9000, { ...IN, balanceSettledAmount: 9000 })])]) });
		expect(filter()).toBeVisible();
	});

	it('filters nothing away where it is not offered, whatever was left pressed', () => {
		eventView.due = true;
		draw({ list: list(online()) });
		expect(cards()).toEqual(['Chloé Martin']);
		expect(folded()).toBe('1 arrivée · 2 personnes · Farid Benali');
	});

	it('shows only the parties that owe something, those already inside first, nothing folded', async () => {
		draw();
		await fireEvent.click(filter());
		expect(filter()).toHaveAttribute('aria-pressed', 'true');
		expect(cards()).toEqual(['Alice Fontaine', 'David Rivière', 'Bruno Petit']);
		expect(document.querySelector('details')).toBeNull();
		await fireEvent.click(filter());
		expect(cards()).toEqual(['Bruno Petit', 'Chloé Martin']);
	});

	it('is what the hours count while it is on', async () => {
		draw({ list: list([...dinner(), seating('d21', 'dinner', '20:15', [party('f', 'Farid Benali', 0)])]) });
		const hours = () => within(screen.getByRole('navigation', { name: 'Filtrer par service' })).getAllByRole('listitem').map(plain);
		expect(hours()).toEqual(['Tous 3', '19 h 00 2', '21 h 15 1']);
		await fireEvent.click(filter());
		expect(hours()).toEqual(['Tous 3', '19 h 00 3', '21 h 15 0']);
	});

	it('works with the search', async () => {
		draw();
		await fireEvent.click(filter());
		await search('david');
		expect(cards()).toEqual(['David Rivière']);
		expect(screen.getByText(/pour « david »/)).toHaveTextContent('1 réservation à régler pour « david ».');
		await search('chloé');
		expect(cards()).toEqual([]);
		expect(screen.getByText(/ne correspond/)).toHaveTextContent('Aucune réservation à régler ne correspond à « chloé ».');
	});

	it('says so when nobody owes anything', async () => {
		draw({ list: list([seating('d19', 'dinner', '18:00', [party('e', 'Emma Roux', 17000, { ...IN, balanceSettledAmount: 17000 })])]) });
		await fireEvent.click(filter());
		expect(screen.getByText('Aucune réservation à régler.')).toBeVisible();
		expect(cards()).toEqual([]);
	});

	it('says which meal it looked at, when the Day has two', async () => {
		draw({ list: list([seating('l12', 'lunch', '11:00', [party('a', 'Alice Fontaine', 100)]), seating('d19', 'dinner', '18:00', [party('c', 'Chloé Martin', 0)])]) });
		await fireEvent.click(screen.getByRole('button', { name: 'Dîner' }));
		await fireEvent.click(filter());
		expect(screen.getByText('Aucune réservation à régler au dîner.')).toBeVisible();
	});

	it('follows the list: a party settled elsewhere leaves it, one settled here stays while it can be undone', async () => {
		const { rerender } = draw();
		await fireEvent.click(filter());
		const settled = (ids: string[], ownUndoLeft?: number) => {
			const seatings = dinner();
			seatings[0].parties = (seatings[0].parties as ReturnType<typeof party>[]).map((p) =>
				ids.includes(p.id) ? { ...p, balanceSettledAmount: p.balanceAmount, balanceSettledAt: new Date(), ownUndoLeft } : p
			);
			return seatings;
		};
		await redraw(rerender, settled(['a'], 45_000));
		expect(cards()).toEqual(['Alice Fontaine', 'David Rivière', 'Bruno Petit']);
		await redraw(rerender, settled(['a'], 0));
		expect(cards()).toEqual(['David Rivière', 'Bruno Petit']);
		await redraw(rerender, settled(['a', 'd', 'b']));
		expect(cards()).toEqual([]);
		expect(screen.getByText('Aucune réservation à régler.')).toBeVisible();
	});

	it('is kept with the search, for this Event and this Day', async () => {
		openEventView('e1', '2026-12-26');
		draw();
		await fireEvent.click(filter());
		keepEventView();
		eventView.of = '';
		eventView.due = false;
		openEventView('e1', '2026-12-26');
		expect(eventView.due).toBe(true);
		openEventView('e1', '2026-12-27');
		expect(eventView.due).toBe(false);
	});
});

describe('the sheet of a scan, and the copy of the Day on the phone', () => {
	const door = { timeZone: 'Europe/Paris', seatings: dinner() as never, seatingId: 'd19' };

	it('say no amount of a party that owes nothing, and that of a guest without a booking', () => {
		expect(scanParty(party('c', 'Chloé Martin', 0), door).balance).toBeNull();
		expect(scanParty(party('w', 'Walter Noir', 9000, { origin: 'walk_in' }), door).balance?.replace(/\s/g, ' ')).toBe('90,00 €');
	});
});

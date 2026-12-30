/**
 * The list of Reservations of an Event: what is left to collect has its column
 * and its total only where something can be.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';
import Reservations from '../../src/routes/(admin)/admin/events/[id]/Reservations.svelte';

const booking = (id: string, guestName: string, balanceAmount: number, changes: object = {}) => ({
	id, guestName, guestEmail: `${id}@example.com`, quantity: 2, totalAmount: 20000, depositAmount: 20000 - balanceAmount, balanceAmount, currency: 'EUR',
	status: 'confirmed', createdAt: '2026-12-08T10:00:00Z', seatingId: 's1', sessionTitle: 'Dinner', sessionStartTime: '2026-12-20T18:30:00Z',
	paymentStatus: 'succeeded', isComp: false, origin: 'online', balanceSettledAt: null, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, arrived: 0,
	dietaryRequirements: null, ...changes,
});
const draw = (depositType: string, depositValue: number, reservations: ReturnType<typeof booking>[]) =>
	render(Reservations, { data: { event: { id: 'e1', depositType, depositValue }, reservations } });

/** Said in the table of a computer and on the cards of a phone. */
const column = () => screen.queryAllByText('Reste à régler').length;
const total = () => screen.queryByText(/Reste à régler \(réservations confirmées\)/);
const oneSeating = () => fireEvent.change(screen.getByLabelText('Filtrer par séance'), { target: { value: 's1' } });
const PAID = [booking('a', 'Alice Fontaine', 0), booking('b', 'Bruno Petit', 0)];

// The filters are in the address: each list starts from a bare one.
afterEach(() => {
	cleanup();
	history.replaceState(null, '', '/');
});

describe('the name of a client', () => {
	it('is the link to their Reservation, in the table and on the card', () => {
		draw('percent', 100, PAID);
		const links = screen.getAllByRole('link', { name: 'Alice Fontaine' });
		expect(links).toHaveLength(2);
		for (const link of links) expect(link).toHaveAttribute('href', '/admin/reservations/a');
	});

	it('leads a card that says every column, with no email and a total of five figures', () => {
		draw('percent', 30, [booking('a', 'Alice Fontaine', 1000000, { totalAmount: 1250000, guestEmail: '' })]);
		const card = screen.getByRole('article', { name: 'Alice Fontaine' });
		expect([...card.querySelectorAll('dt')].map((name) => name.textContent)).toEqual(['Séance', 'Total', 'Reste à régler', 'Personnes', 'Paiement', 'Date']);
		expect(card.textContent!.replace(/\s/g, ' ')).toContain('12 500,00 €');
	});
});

describe('an Event paid online', () => {
	it('with nothing due: neither the column nor the total, on a computer and on a phone', async () => {
		draw('percent', 100, PAID);
		expect(column()).toBe(0);
		await oneSeating();
		expect(total()).toBeNull();
		expect(screen.getAllByRole('columnheader')).toHaveLength(6);
		expect(screen.getAllByRole('row')[1].querySelectorAll('td')).toHaveLength(6);
	});

	it('with a guest who came without a booking: both, as before', async () => {
		draw('percent', 100, [...PAID, booking('c', 'Chloé Martin', 20000, { origin: 'walk_in', paymentStatus: 'none' })]);
		// One header, and one card each.
		expect(column()).toBe(4);
		await oneSeating();
		expect(total()).toHaveTextContent('200,00 €');
	});

	it('once that guest has paid, or is cancelled: neither again', () => {
		draw('percent', 100, [
			booking('c', 'Chloé Martin', 20000, { balanceSettledAmount: 20000 }),
			booking('d', 'David Rivière', 20000, { status: 'cancelled' }),
		]);
		expect(column()).toBe(0);
	});
});

describe('an Event with something to pay on the spot', () => {
	it.each([['percent', 30], ['fixed', 2000], ['none', 0]])('%s %i: the column is there, even with nothing due', (type, value) => {
		draw(type, value, PAID);
		expect(column()).toBe(3);
	});
});

describe('the Seatings that someone waits for', () => {
	it('are named with their places, and lead to their line', () => {
		render(Reservations, {
			data: { event: { id: 'e1' }, reservations: [], waited: [{ id: 's1', day: 'ven. 22 janv.', meal: 'Dîner de 19 h 00', seats: '12 places, aucune libre', waiting: 3 }] },
		});
		const list = screen.getByRole('list', { name: 'Liste d’attente' });
		expect(list).toHaveTextContent('ven. 22 janv. · Dîner de 19 h 00 · 12 places, aucune libre 3 en attente');
		expect(screen.getByRole('link', { name: '3 en attente' })).toHaveAttribute('href', '/admin/waitlist?session=s1');
	});
});

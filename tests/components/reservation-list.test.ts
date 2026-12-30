/**
 * The list of Reservations of an Event: one line each, and the total left to collect of a
 * Seating only where something can be.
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

/** What a line says is left to collect, under its amount. */
const left = () => screen.queryAllByText(/^Reste\s/).map((said) => said.textContent!.replace(/\s/g, ' '));
const total = () => screen.queryByText(/Reste à régler \(réservations confirmées\)/);
const oneSeating = () => fireEvent.change(screen.getByLabelText('Filtrer par séance'), { target: { value: 's1' } });
const said = (name: string) => screen.getByRole('link', { name }).closest('li')!.textContent!.replace(/\s+/g, ' ').trim();
const PAID = [booking('a', 'Alice Fontaine', 0), booking('b', 'Bruno Petit', 0)];

// The filters are in the address: each list starts from a bare one.
afterEach(() => {
	cleanup();
	history.replaceState(null, '', '/');
});

describe('the line of a Reservation', () => {
	it('has the name of the client as its one link, to their Reservation', () => {
		draw('percent', 100, PAID);
		expect(screen.getByRole('link', { name: 'Alice Fontaine' })).toHaveAttribute('href', '/admin/reservations/a');
		expect(screen.getByRole('list', { name: 'Réservations' }).querySelectorAll('a')).toHaveLength(2);
	});

	it('says how many, who, which Seating, the amount and how it is paid', () => {
		draw('percent', 100, [booking('a', 'Alice Fontaine', 0, { arrived: 1 })]);
		expect(said('Alice Fontaine')).toBe('2 personnes Alice Fontaine a@example.com Dinner 1 / 2 arrivées Réservée le 8 déc. 2026 200,00 € Payé');
	});

	it('holds with no email and a total of five figures, and marks a diet', () => {
		draw('percent', 30, [booking('a', 'Alice Fontaine', 1000000, { totalAmount: 1250000, guestEmail: '', dietaryRequirements: 'Sans gluten' })]);
		expect(said('Alice Fontaine')).toContain('12 500,00 € Reste 10 000,00 €');
		expect(screen.getByTitle('Allergies ou régime : Sans gluten')).toHaveTextContent('Régime');
	});

	it('says in words what is closed, an invitation and a guest who came without booking', () => {
		draw('percent', 100, [
			booking('a', 'Alice Fontaine', 0, { status: 'cancelled' }),
			booking('b', 'Bruno Petit', 0, { isComp: true, totalAmount: 0 }),
			booking('c', 'Chloé Martin', 0, { origin: 'walk_in' }),
		]);
		expect(said('Alice Fontaine')).toMatch(/Annulée$/);
		expect(said('Bruno Petit')).toMatch(/Invitation$/);
		expect(said('Chloé Martin')).toContain('Walk-in');
	});
});

describe('an Event paid online', () => {
	it('with nothing due: nothing left on a line, and no total', async () => {
		draw('percent', 100, PAID);
		expect(left()).toEqual([]);
		await oneSeating();
		expect(total()).toBeNull();
	});

	it('with a guest who came without a booking: their line says it, and the total too', async () => {
		draw('percent', 100, [...PAID, booking('c', 'Chloé Martin', 20000, { origin: 'walk_in', paymentStatus: 'none' })]);
		expect(left()).toEqual(['Reste 200,00 €']);
		await oneSeating();
		expect(total()).toHaveTextContent('200,00 €');
	});

	it('once that guest has paid, or is cancelled: neither again', async () => {
		draw('percent', 100, [
			booking('c', 'Chloé Martin', 20000, { balanceSettledAmount: 20000 }),
			booking('d', 'David Rivière', 20000, { status: 'cancelled' }),
		]);
		expect(left()).toEqual([]);
		await oneSeating();
		expect(total()).toBeNull();
	});
});

describe('an Event with something to pay on the spot', () => {
	it.each([['percent', 30], ['fixed', 2000], ['none', 0]])('%s %i: the total of a Seating is there, even with nothing due', async (type, value) => {
		draw(type, value, PAID);
		await oneSeating();
		expect(total()).toHaveTextContent('0,00 €');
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

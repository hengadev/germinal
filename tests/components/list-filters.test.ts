/**
 * What is chosen on a list of the admin lives in its address: a filter changes the address,
 * the address changes the menus, and there is always a way back to the whole list.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Reservations from '../../src/routes/(admin)/admin/reservations/+page.svelte';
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

/**
 * Giving money back from a guest's card, in the staff app: the booking stays, the amount is
 * chosen each time, and the sheet says what is left when a colleague was faster.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CancelRefundSheet from '../../src/lib/components/staff/arrivees/CancelRefundSheet.svelte';
import { cancelRefundForm, closeCancelRefund, openCancelRefund, type CancelRefundTarget } from '../../src/lib/components/staff/arrivees/cancel-refund.svelte.ts';
import PartyCard from '../../src/lib/components/staff/arrivees/PartyCard.svelte';
import Journal from '../../src/routes/(admin)/admin/audit-log/+page.svelte';
import Bookings from '../../src/routes/(admin)/admin/reservations/+page.svelte';
import { formatCurrency } from '../../src/lib/utils/currency.ts';
import { answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const euros = (cents: number) => formatCurrency(cents, 'EUR', 'fr-FR');
/** What is on screen, whatever the kind of its spaces. */
const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

beforeEach(() => {
	// Without animations, which the browser of the tests does not have.
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
});
afterEach(() => {
	cleanup();
	closeCancelRefund();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe('the menu of a guest', () => {
	const REFUND = 'Rembourser sans annuler';
	const party = { id: 'r1', guestName: 'Greta Olsen', quantity: 2, arrived: 0, currency: 'EUR', paidOnline: 4000, refundable: 2500, suggestedRefund: 2000 };
	const drawCard = (props: object) =>
		render(WithToasts, {
			component: PartyCard,
			party,
			fields: { guestList: true, dietary: false, contact: false },
			seatingLabel: '19 h 30',
			...props,
		});
	async function openMenu(props: object = {}) {
		drawCard({ canCancelRefund: true, ...props });
		await fireEvent.keyDown(screen.getByRole('button', { name: 'Actions pour Greta Olsen' }), { key: 'Enter' });
		return (await screen.findAllByRole('menuitem')).map(plain);
	}

	it('tells giving money back from cancelling', async () => {
		expect(await openMenu()).toEqual([REFUND, 'Annuler la réservation']);
		await fireEvent.click(screen.getByRole('menuitem', { name: REFUND }));
		await waitFor(() => expect(cancelRefundForm.kind).toBe('refund'));
		expect(cancelRefundForm.target).toMatchObject({ reservationId: 'r1', guestName: 'Greta Olsen', seatingLabel: '19 h 30', paidOnline: 4000, refundable: 2500 });
	});

	it('does not offer it when nothing is left to give back', async () => {
		expect(await openMenu({ party: { ...party, refundable: 0 } })).toEqual(['Annuler la réservation']);
	});

	it('does not offer it to someone who may only change the number of guests', () => {
		drawCard({ canChangeParty: true, seating: { startTime: '2099-01-22T18:30:00Z' } });
		expect(screen.getAllByRole('button').map(plain)).toEqual(['Modifier le nombre']);
	});
});

describe('the sheet « Rembourser sans annuler »', () => {
	const target = { reservationId: 'r1', guestName: 'Greta Olsen', quantity: 2, seatingLabel: '19 h 30', paidOnline: 4000, refundable: 4000, suggested: 4000, currency: 'EUR', guestReach: 'email' as const, collectedOnSite: 0 };
	const STAYS = /^La réservation reste valable\./;

	function open(changes: Partial<CancelRefundTarget> = {}) {
		render(WithToasts, { component: CancelRefundSheet });
		flushSync(() => openCancelRefund('refund', { ...target, ...changes }));
	}
	const field = () => screen.getByLabelText('Montant à rembourser') as HTMLInputElement;
	const amounts = () => screen.getAllByRole('definition').map(plain);
	const give = async (amount: string) => {
		await fireEvent.input(field(), { target: { value: amount } });
		await fireEvent.click(screen.getByRole('button', { name: /^Rembourser/ }));
	};
	const sent = () => received.map((form) => Object.fromEntries(form));
	const refuseWith = (data: Record<string, unknown>) => answerWith({ type: 'failure', status: 422, location: '/', data });
	const succeedWith = (message: string) => answerWith({ type: 'success', status: 200, location: '/', data: { message } });

	it('says what was paid, what was given back, and that the booking stays', () => {
		open({ refundable: 2500 });
		expect(screen.getByRole('dialog', { name: 'Rembourser sans annuler' })).toBeVisible();
		expect(amounts()).toEqual([4000, 1500].map((cents) => euros(cents).replace(/\s/g, ' ')));
		expect(plain(screen.getByText(/^maximum/))).toBe(`maximum : ${euros(2500).replace(/\s/g, ' ')}`);
		expect(screen.getByText(STAYS)).toBeVisible();
	});

	it('says beforehand what a cancelled gift card cannot take back, whatever the amount typed', async () => {
		open({ depositHeld: { giftCard: 0, bankCard: 1000, lost: 3000, giftCardRefusal: 'cancelled' } });
		const owed = () => screen.getByText(/à rendre autrement/);
		expect(owed()).toHaveClass('invisible');
		await fireEvent.input(field(), { target: { value: '10' } });
		expect(owed()).toHaveClass('invisible');
		await fireEvent.input(field(), { target: { value: '15' } });
		expect(owed()).not.toHaveClass('invisible');
		expect(plain(owed())).toBe('Carte cadeau annulée : 5,00 € à rendre autrement.');
	});

	it('leaves the amount to choose: a hurried tap gives nothing back', async () => {
		open();
		expect(field()).toHaveValue('');
		await fireEvent.click(screen.getByRole('button', { name: 'Rembourser' }));
		expect(received).toEqual([]);
	});

	it('sends the amount with what it showed, then names the guest in a toast', async () => {
		succeedWith('15,00 € remboursés. La réservation reste valable.');
		open();
		await give('15');
		await waitFor(() => expect(toastsShown()).toEqual(['15,00 € remboursés. La réservation reste valable.']));
		expect(screen.getByRole('listitem', { name: 'Greta Olsen' })).toBeInTheDocument();
		expect(sent()).toEqual([{ reservationId: 'r1', refundableShown: '4000', amount: '15' }]);
		// Read again where it is: the address of the page has the tab, the meal and the hour.
		expect(update).toHaveBeenCalledExactlyOnceWith({ navigate: false });
		expect(cancelRefundForm.kind).toBeNull();
	});

	it('shows what is left when a colleague was faster, and waits for another choice', async () => {
		refuseWith({ reservationId: 'r1', error: '10,00 € viennent d’être remboursés.', refundable: 3000 });
		open();
		await give('15');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('10,00 € viennent d’être remboursés.'));
		expect(amounts()[1]).toBe(euros(1000).replace(/\s/g, ' '));
		expect(field()).toHaveValue('');
		// The list behind had the old amount too.
		expect(refreshAll).toHaveBeenCalledOnce();

		succeedWith('fait');
		await give('5');
		await waitFor(() => expect(sent()[1]).toMatchObject({ refundableShown: '3000', amount: '5' }));
	});

	it('asks for the rest only, when a part was given back', async () => {
		refuseWith({ reservationId: 'r1', error: 'Stripe a refusé 5,00 €.', refundable: 3000, missing: 500 });
		open();
		await give('15');
		await waitFor(() => expect(field()).toHaveValue('5'));
	});

	it('keeps the amount after a refusal, says why in place of its text, and forgets it once closed', async () => {
		refuseWith({ reservationId: 'r1', error: 'Stripe a refusé le remboursement.' });
		open();
		await give('15');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Stripe a refusé le remboursement.'));
		expect(field()).toHaveValue('15');
		// Hidden, and still there: it keeps the place, so that the button does not move.
		expect(screen.getByText(STAYS).closest('.invisible')).not.toBeNull();

		flushSync(closeCancelRefund);
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		flushSync(() => openCancelRefund('cancel', target));
		expect(screen.getByRole('dialog', { name: 'Annuler la réservation' })).toBeVisible();
		expect(screen.queryByRole('alert')).toBeNull();
	});
});

describe('in the admin area', () => {
	it('a deposit given back in part is not listed as « Aucun » payment', () => {
		const booking = (id: string, paymentStatus: string) => ({
			id, paymentStatus, status: 'confirmed', guestName: id, guestEmail: `${id}@example.com`, quantity: 2, totalAmount: 5000, depositAmount: 4000, balanceAmount: 1000,
			currency: 'EUR', eventTitle: 'Dîner', sessionTitle: 'Dîner', sessionStartTime: '2099-01-22T18:30:00Z', timeZone: 'Europe/Paris', createdAt: '2099-01-01T10:00:00Z',
		});
		render(Bookings, { data: { reservations: [booking('a', 'partially_refunded'), booking('b', 'processing'), booking('c', 'none'), booking('d', 'gift_card')], total: 4, found: 4, page: 1, pageCount: 1, balance: null, seatings: { upcoming: [], past: [] }, filters: { search: '', status: '', seating: '', sort: '' } } } as never);
		// In the table of a computer, and in the card of a phone.
		for (const label of ['Partiellement remboursé', 'En cours', 'Aucun', 'Carte cadeau']) expect(screen.getAllByText(label)).toHaveLength(2);
	});

	it('the Journal names a refund that did not go through', () => {
		render(Journal, { data: { entries: [{ id: 'l1', action: 'reservation.refund_failed', entityType: 'reservation', entityId: 'r1', admin: null, createdAt: '2099-01-22T18:30:00Z' }] } } as never);
		expect(screen.getAllByText('Remboursement non abouti')).toHaveLength(2);
	});
});

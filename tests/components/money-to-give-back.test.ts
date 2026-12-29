/**
 * What an Admin reads and presses when money did not go back: the reasons and
 * the buttons of À traiter, and « C'est rendu », there and on the page of the
 * Reservation.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ToDo from '../../src/routes/(admin)/admin/a-traiter/+page.svelte';
import Journal from '../../src/routes/(admin)/admin/audit-log/+page.svelte';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import CancelRefundSheet from '../../src/lib/components/staff/arrivees/CancelRefundSheet.svelte';
import { closeCancelRefund, openCancelRefund } from '../../src/lib/components/staff/arrivees/cancel-refund.svelte.ts';
import { answerWith, received, update } from './app-forms.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));

const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
});
afterEach(() => {
	cleanup();
	closeCancelRefund();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const alert = (changes: object) => ({
	kind: 'refund_failed', reservationId: 'r1', guestName: 'Elio Conti', eventTitle: 'Dîner', seatingStart: '2026-12-20T19:00:00Z',
	amount: 3500, currency: 'EUR', detail: 'Paiement déjà remboursé', stripeSays: null, guestWasTold: false, href: '/admin/reservations/r1', ...changes,
});
const toDo = (changes: object) => render(WithToasts, { component: ToDo, data: { alerts: [alert(changes)] } });

describe('À traiter', () => {
	it('gives the reason in French, and nothing to unfold when it is known', () => {
		toDo({});
		expect(screen.getByText('Paiement déjà remboursé')).toBeVisible();
		expect(document.querySelector('details')).toBeNull();
	});

	it('folds the sentence of Stripe under a reason that it does not know', async () => {
		toDo({ detail: 'Refus de Stripe, voir le détail', stripeSays: 'Something went wrong.' });
		expect(screen.getByText('Refus de Stripe, voir le détail')).toBeVisible();
		const folded = screen.getByText('Something went wrong.').closest('details')!;
		expect(folded.open).toBe(false);
	});

	it('says that the guest was told of a refund that did not come', () => {
		toDo({ guestWasTold: true });
		expect(screen.getByText(/le client a été prévenu d’un remboursement qui n’est pas venu/)).toBeVisible();
	});

	it('a dispute leads to Stripe, in a new tab, and to the booking', () => {
		toDo({ kind: 'dispute_open', href: 'https://dashboard.stripe.com/disputes/dp_1' });
		const answer = screen.getByRole('link', { name: 'Répondre dans Stripe ↗' });
		expect(answer).toHaveAttribute('href', 'https://dashboard.stripe.com/disputes/dp_1');
		expect(answer).toHaveAttribute('target', '_blank');
		const booking = screen.getByRole('link', { name: 'Voir la réservation' });
		expect(booking).toHaveAttribute('href', '/admin/reservations/r1');
		expect(booking).not.toHaveAttribute('target');
		expect(screen.queryByRole('link', { name: 'Ouvrir' })).toBeNull();
	});
});

describe('« C’est rendu »', () => {
	const open = async () => {
		await fireEvent.click(screen.getByRole('button', { name: 'C’est rendu' }));
		const dialog = await screen.findByRole('dialog');
		await waitFor(() => expect(within(dialog).getByRole('heading')).toBeVisible());
		return within(dialog);
	};
	const lost = () => toDo({ kind: 'gift_card_lost', detail: 'Carte cadeau annulée : 35,00 € à rendre autrement.', owedUpTo: 3500 });

	it('asks once, in a window, and « Retour » does nothing', async () => {
		lost();
		const dialog = await open();
		expect(plain(dialog.getByRole('heading'))).toBe('35,00 € rendus à Elio Conti autrement que sur sa carte cadeau ?');
		await fireEvent.click(dialog.getByRole('button', { name: 'Retour' }));
		expect(received).toEqual([]);
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	it('sends which amount it is, then says it in a toast', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { message: 'c’est noté' } });
		lost();
		await fireEvent.click((await open()).getByRole('button', { name: 'Confirmer' }));
		await waitFor(() => expect(toastsShown()).toEqual(['c’est noté']));
		expect(received.map((form) => Object.fromEntries(form))).toEqual([{ reservationId: 'r1', upTo: '3500' }]);
		expect(update).toHaveBeenCalledOnce();
	});

	it('keeps the page and the window when nothing comes back', async () => {
		answerWith({ type: 'error', error: new Error('Failed to fetch') } as never);
		lost();
		const dialog = await open();
		await fireEvent.click(dialog.getByRole('button', { name: 'Confirmer' }));
		await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent('Pas de réseau. Réessayez : ce ne sera compté qu’une fois.'));
		expect(update).not.toHaveBeenCalled();
		expect(dialog.getByRole('button', { name: 'Confirmer' })).toBeEnabled();
	});

	it('is on the page of the booking too, which then says when it was given back', async () => {
		const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2026-12-20T18:30:00Z', endTime: '2026-12-20T21:30:00Z', event: { titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } };
		const reservation = {
			id: 'r1', accessToken: 'token', status: 'cancelled', isComp: false, quantity: 4, currency: 'EUR',
			guestName: 'Elio Conti', guestEmail: 'elio@example.com', guestPhone: null, createdAt: '2026-12-08T10:00:00Z',
			totalAmount: 3500, depositAmount: 3500, balanceAmount: 0, balanceSettledAmount: 0, giftCardPaidAtDoor: 0,
			giftCardAmount: 3500, giftCardRefunded: 0, giftCardOwedOtherwise: 3500, giftCardOwedUpTo: 3500, givenOtherwise: [] as object[],
			extras: [], checkIns: [], giftCardDoorRedemptions: [], payment: null, session: seating,
		};
		const party = {
			depositPaid: 0, depositHeld: { giftCard: 0, bankCard: 0, lost: 0, giftCardRefusal: 'cancelled' },
			checkedIn: 0, availableCapacity: 10, totalCapacity: 10, refundPolicy: null, seatingStart: seating.startTime,
		};
		const show = (changes: object) => render(WithToasts, { component: Booking, data: { reservation: { ...reservation, ...changes }, party, cancellation: null } });
		show({});
		expect(plain((await open()).getByRole('heading'))).toBe('35,00 € rendus à Elio Conti autrement que sur sa carte cadeau ?');
		cleanup();

		// Half past midnight in Paris: still the 25th in UTC.
		show({ giftCardOwedOtherwise: 0, givenOtherwise: [{ amount: 3500, at: '2026-12-25T23:30:00Z' }] });
		expect(plain(screen.getByText(/rendus autrement le/))).toBe('35,00 € rendus autrement le 26 déc. 2026');
		expect(screen.queryByRole('button', { name: 'C’est rendu' })).toBeNull();
	});
});

describe('elsewhere', () => {
	it('the Journal names who acted without an account', () => {
		const line = (id: string, action: string, metadata: object | null) => ({ id, action, metadata, entityType: 'reservation', entityId: 'r1', admin: null, createdAt: '2026-12-22T18:30:00Z' });
		render(Journal, { data: { entries: [
			line('1', 'reservation.refund_failed', { by: 'stripe' }),
			line('2', 'reservation.refund_failed', { by: 'guest' }),
			line('3', 'reservation.given_otherwise', { amount: 3500 }),
		] } } as never);
		// In the table of a computer, and in the card of a phone.
		for (const text of ['Stripe', 'Client', 'Administrateur supprimé', 'Rendu autrement']) expect(screen.getAllByText(text)).toHaveLength(2);
	});

	it('the staff app closes the sheet of an evening that is cancelled, and says what is left to do', async () => {
		const message = 'Réservation annulée. Le remboursement de 40,00 € n’est pas passé : prévenez un administrateur.';
		answerWith({ type: 'success', status: 200, location: '/', data: { message, unfinished: true } });
		render(WithToasts, { component: CancelRefundSheet });
		openCancelRefund('cancel', { reservationId: 'r1', guestName: 'Elio Conti', quantity: 2, seatingLabel: '19 h 30', paidOnline: 4000, refundable: 4000, suggested: 4000, currency: 'EUR', guestReach: 'email', collectedOnSite: 0 });
		await fireEvent.submit((await screen.findByRole('dialog')).querySelector('form')!);
		await waitFor(() => expect(toastsShown()).toEqual([message]));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});
});

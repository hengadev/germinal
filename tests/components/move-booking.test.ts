/**
 * « Déplacer » on the page of a Reservation: the button, the panel of the times
 * of the meal, what it says before and after, and what it does with a refusal.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import MoveBooking from '../../src/lib/components/admin/MoveBooking.svelte';
import { AROUND_A_BOOKING, CLIENT_NAME } from './booking-page.ts';
import { answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));

const hour = (time: string) => time.replaceAll(' ', '\u00a0');
const time = (id: string, at: string, seatsLeft: number | null, onSale = true) => ({ id, hour: hour(at), seatsLeft, onSale });
const EARLY = time('early', '19 h 00', 8);
const LATE = time('late', '21 h 15', 11);
const LAST = time('last', '22 h 30', null);
const choices = (...times: ReturnType<typeof time>[]) => ({ meal: 'Dîner du samedi 26 décembre', fromSeatingId: 'early', times });

const onsuccess = vi.fn();
type Props = Partial<{ choices: ReturnType<typeof choices> | null; quantity: number; reach: 'email' | 'sms' | 'none' }>;
const props = (changes: Props = {}) => ({ component: MoveBooking, choices: choices(EARLY, LATE), guestName: 'Paul Martin', quantity: 2, reach: 'email' as const, onsuccess, ...changes });
const show = (changes?: Props) => render(WithToasts, props(changes));

const opener = () => screen.queryByRole('button', { name: 'Déplacer' });
const open = () => fireEvent.click(opener()!);
const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });
const sender = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Déplacer( à|$)/ });
const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();
/** The line of each time, as a screen reader says it. */
const lines = () =>
	screen.getAllByRole('radio').map((input) => {
		const line = input.closest('label')!.cloneNode(true) as Element;
		line.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
		return plain(line);
	});
const refused = (error: string) =>
	answerWith({ type: 'failure', status: 400, location: '/', data: { error, field: 'toSeatingId' } });
const moved = (message: string, email: 'sent' | 'failed' | null = 'sent') =>
	answerWith({ type: 'success', status: 200, location: '/', data: { success: true, message, email, seatsLeft: 9 } });

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe('the panel', () => {
	it('has no button when there is no other time', () => {
		show({ choices: null });
		expect(opener()).toBeNull();
		expect(document.querySelector('form')).toBeNull();
	});

	it('shows the meal and its times, the present one marked and not to be chosen', async () => {
		show({ choices: choices(EARLY, LATE, LAST, time('full', '23 h 00', 0), time('hidden', '23 h 30', 1, false)), quantity: 1 });
		await open();
		expect(screen.getByRole('group', { name: 'Dîner du samedi 26 décembre' })).toBeVisible();
		expect(lines()).toEqual([
			'19 h 00 · son heure actuelle',
			'21 h 15 · 11 places libres',
			'22 h 30 · Sans limite',
			'23 h 00 · Complet',
			'23 h 30 · 1 place libre · hors vente',
		]);
		expect(radio(/son heure actuelle/)).toBeDisabled();
		expect(screen.getByText('Paul Martin recevra un email avec le nouvel horaire.')).toBeVisible();
		expect(screen.getByText('Pour un autre jour : annulez avec remboursement intégral, puis le client réserve à nouveau.')).toBeVisible();
	});

	it('has the only other time chosen, names it on the button, and takes the keyboard there', async () => {
		show();
		await open();
		expect(radio(/21\sh\s15/)).toBeChecked();
		expect(radio(/21\sh\s15/)).toHaveFocus();
		expect(plain(sender())).toBe('Déplacer à 21 h 15');
	});

	it('chooses none among several, and says to choose without sending anything', async () => {
		show({ choices: choices(EARLY, LATE, LAST) });
		await open();
		expect(screen.getAllByRole('radio').filter((input) => (input as HTMLInputElement).checked)).toEqual([]);
		await fireEvent.click(sender());
		expect(await screen.findByText('Choisissez un horaire.')).toBeVisible();
		expect(received).toEqual([]);
		await fireEvent.click(radio(/22\sh\s30/));
		await fireEvent.input(radio(/22\sh\s30/));
		expect(screen.queryByText('Choisissez un horaire.')).toBeNull();
		expect(plain(sender())).toBe('Déplacer à 22 h 30');
	});

	it('lets a full time be chosen, and then says by how many it is exceeded', async () => {
		show({ choices: choices(EARLY, time('late', '21 h 15', 0), LAST) });
		await open();
		expect(lines()[1]).toBe('21 h 15 · Complet');
		await fireEvent.click(radio(/21\sh\s15/));
		expect(lines()[1]).toBe('21 h 15 · Complet, 2 personnes de trop');
		expect(sender()).toBeEnabled();
	});

	it('says of a full time off sale both that it is exceeded and that the site hides it', async () => {
		show({ choices: choices(EARLY, time('late', '21 h 15', 0, false)) });
		await open();
		expect(lines()[1]).toBe('21 h 15 · Complet, 2 personnes de trop · hors vente');
	});

	it.each(['sms', 'none'] as const)('says to call a client without an email (%s)', async (reach) => {
		show({ reach });
		await open();
		expect(screen.getByText('Le client ne sera pas prévenu : appelez-le.')).toBeVisible();
		expect(screen.queryByText(/recevra un email/)).toBeNull();
	});

	it('goes away when the Reservation can no longer be moved, with nothing to say', async () => {
		const { rerender } = show();
		await open();
		await rerender(props({ choices: null }));
		expect(document.querySelector('form')).toBeNull();
	});

	it('closes with « Fermer » or Escape, and gives the keyboard back to its button', async () => {
		show();
		await open();
		await fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
		await waitFor(() => expect(opener()).toHaveFocus());
		await open();
		await fireEvent.keyDown(radio(/21\sh\s15/), { key: 'Escape' });
		await waitFor(() => expect(opener()).toHaveFocus());
		expect(received).toEqual([]);
	});
});

describe('a Move', () => {
	it('sends the hour shown as the present one, closes, and gives the keyboard back', async () => {
		moved('On attend Paul Martin à 21 h 15.');
		show();
		await open();
		await fireEvent.click(sender());
		await waitFor(() => expect(onsuccess).toHaveBeenCalled());
		expect(Object.fromEntries(received[0])).toEqual({ fromSeatingId: 'early', toSeatingId: 'late' });
		expect(document.querySelector('form')).toBeNull();
		expect(update).toHaveBeenCalledWith({ reset: undefined, navigate: false });
		expect(opener()).toHaveFocus();
	});

	it('leaves the keyboard on the title of the page when no other time is left', async () => {
		const title = document.body.appendChild(document.createElement('h1'));
		moved('On attend Paul Martin à 21 h 15.');
		const { rerender } = show();
		onsuccess.mockImplementationOnce(() => rerender(props({ choices: null })));
		await open();
		await fireEvent.click(sender());
		await waitFor(() => expect(title).toHaveFocus());
		expect(opener()).toBeNull();
		title.remove();
	});

	it('keeps the sentence of a refusal in the panel, on the page read again', async () => {
		const sentence = 'Cette réservation a été annulée : elle ne peut plus être déplacée.';
		refused(sentence);
		const { rerender } = show();
		refreshAll.mockImplementationOnce(async () => rerender(props({ choices: null })));
		await open();
		await fireEvent.click(sender());
		expect(await screen.findByText(sentence)).toBeVisible();
		expect(screen.queryByRole('radio')).toBeNull();
		expect(screen.queryByRole('button', { name: /^Déplacer/ })).toBeNull();
		expect(screen.queryByText(/^Pour un autre jour/)).toBeNull();
		await waitFor(() => expect(screen.getByRole('button', { name: 'Fermer' })).toHaveFocus());
		expect(onsuccess).not.toHaveBeenCalled();
		await fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
		expect(document.querySelector('form')).toBeNull();
	});

	it('chooses nothing by itself once a colleague has moved the client', async () => {
		refused('Cette réservation a déjà été déplacée : on attend Paul Martin à 21 h 15.');
		const { rerender } = show();
		refreshAll.mockImplementationOnce(async () => rerender(props({ choices: { ...choices(EARLY, LATE), fromSeatingId: 'late' } })));
		await open();
		await fireEvent.click(sender());
		expect(await screen.findByText(/^Cette réservation a déjà été déplacée/)).toBeVisible();
		expect(radio(/19\sh\s00/)).not.toBeChecked();
		expect(radio(/21\sh\s15/)).toBeDisabled();
		expect(plain(sender())).toBe('Déplacer');
	});

	it('keeps what was chosen when no answer comes, and leaves the page as it is', async () => {
		answerWith({ type: 'error', error: new Error('Failed to fetch') } as never);
		show({ choices: choices(EARLY, LATE, LAST) });
		await open();
		await fireEvent.click(radio(/22\sh\s30/));
		await fireEvent.click(sender());
		expect(await screen.findByText(/Rechargez la page pour voir si c’est fait\./)).toBeVisible();
		expect(radio(/22\sh\s30/)).toBeChecked();
		expect(refreshAll).not.toHaveBeenCalled();
		expect(update).not.toHaveBeenCalled();
	});
});

describe('on the page of the Reservation', () => {
	const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2026-12-26T18:00:00Z', endTime: '2026-12-26T20:00:00Z', event: { titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } };
	const reservation = {
		...CLIENT_NAME, id: 'r1', status: 'confirmed', currency: 'EUR', accessToken: 'token', isComp: false, quantity: 2, guestName: 'Paul Martin',
		guestEmail: 'paul@example.com', guestPhone: null, createdAt: '2026-12-08T10:00:00Z', totalAmount: 0, depositAmount: 0, balanceAmount: 0,
		balanceSettledAmount: 0, giftCardPaidAtDoor: 0, giftCardAmount: 0, giftCardRefunded: 0, giftCardOwedOtherwise: 0, giftCardOwedUpTo: 0,
		givenOtherwise: [], extras: [], checkIns: [], giftCardDoorRedemptions: [], payment: null, session: seating,
	};
	const party = { depositPaid: 0, depositHeld: { giftCard: 0, bankCard: 0, lost: 0, giftCardRefusal: null }, checkedIn: 0, availableCapacity: 10, totalCapacity: 10, refundPolicy: null, seatingStart: seating.startTime, guestReach: 'email' };
	const page = () =>
		render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation, party, cancellation: null, refundOwed: null, move: choices(EARLY, LATE) } });

	it.each([
		['sent', 'On attend Paul Martin à 21 h 15.', 'Succès'],
		['failed', 'On attend Paul Martin à 21 h 15. L’email n’est pas parti.', 'Attention'],
	] as const)('has « Déplacer » among the actions, and says the result in a toast (email %s)', async (email, message, title) => {
		moved(message, email);
		page();
		await open();
		await fireEvent.click(sender());
		await waitFor(() => expect(toastsShown()).toEqual([message]));
		expect(screen.getByRole('listitem', { name: title })).toBeVisible();
	});
});

/**
 * What an Admin reads and presses on the page of a Reservation to give money
 * back, and to put back a Balance settled by mistake.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import { AROUND_A_BOOKING, CLIENT_NAME } from './booking-page.ts';
import RefundPanel from '../../src/lib/components/admin/RefundPanel.svelte';
import { forgetRefund } from '../../src/lib/components/admin/refund-panel.svelte.ts';
import { answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));

const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
	forgetRefund();
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const HELD = { giftCard: 0, bankCard: 10000, lost: 0, giftCardRefusal: null };
const REFUSED = { kind: 'refund_failed', amount: 4320, detail: 'Plus assez d’argent sur le compte Stripe', stripeSays: null, guestWasTold: false, unanswered: false };
const reservation = { id: 'r1', status: 'confirmed', currency: 'EUR', guestEmail: 'elio@example.com' };
type Changes = { reservation?: object; held?: object; owed?: object | null; guestReach?: 'email' | 'sms' | 'none' };
const props = ({ reservation: changes, held, owed, guestReach = 'email' }: Changes = {}) => ({
	component: RefundPanel, reservation: { ...reservation, ...changes }, held: { ...HELD, ...held }, owed: owed === undefined ? REFUSED : owed, guestReach,
});
const show = (changes?: Changes) => render(WithToasts, props(changes));
const opener = () => screen.queryByRole('button', { name: 'Traiter le remboursement' });
const open = () => fireEvent.click(opener()!);
const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Montant à rembourser' });
const type = async (value: string) => {
	await fireEvent.input(field(), { target: { value } });
	await fireEvent.blur(field());
};
const sender = () => screen.getByRole('button', { name: /^Rembourser/ });

describe('closed', () => {
	it('says the amount and the reason, and sends nothing', async () => {
		show();
		expect(plain(screen.getByText(/^Remboursement de/))).toBe('Remboursement de 43,20 € refusé par Stripe : Plus assez d’argent sur le compte Stripe');
		expect(document.querySelector('form')).toBeNull();
		await open();
		expect(received).toEqual([]);
		expect(opener()).toBeNull();
	});

	it.each([
		['a payment without a seat', { ...REFUSED, kind: 'paid_without_seat', detail: 'Payé le samedi 26 décembre 2026 à 20:05' }, 'Payé sans place : 43,20 € à rendre. Payé le samedi 26 décembre 2026 à 20:05.'],
		['a request without an answer', { ...REFUSED, unanswered: true, stripeSays: 'Connection lost.' }, /^Remboursement de 43,20 € sans réponse de Stripe : l’argent est peut-être parti\./],
		['a refusal that has no name', { ...REFUSED, stripeSays: 'Something new.' }, 'Remboursement de 43,20 € refusé par Stripe : voir le détail.'],
	])('says what it is of %s', (_what, owed, text) => {
		show({ owed });
		expect(plain(screen.getByText(/43,20/))).toEqual(typeof text === 'string' ? text : expect.stringMatching(text));
	});

	it('offers nothing for a Reservation that is owed nothing, unless it is cancelled', () => {
		show({ owed: null });
		expect(opener()).toBeNull();
		cleanup();
		show({ owed: null, reservation: { status: 'cancelled' } });
		expect(opener()).toBeVisible();
		cleanup();
		show({ owed: null, reservation: { status: 'cancelled' }, held: { bankCard: 0 } });
		expect(opener()).toBeNull();
	});
});

describe('open', () => {
	it('holds the amount owed, names it on the button, and says what will happen', async () => {
		show();
		await open();
		expect(field()).toHaveValue('43,20');
		expect(plain(sender())).toBe('Rembourser 43,20 €');
		expect(screen.getByText('La réservation reste valable. Le remboursement est définitif et le client reçoit un email.')).toBeVisible();
		await fireEvent.click(screen.getByRole('button', { name: 'Retour' }));
		expect(received).toEqual([]);
	});

	it('takes less, never more than what can be given back', async () => {
		show();
		await open();
		await type('100,01');
		await fireEvent.click(sender());
		expect(received).toEqual([]);
		expect(plain(screen.getByText(/Le maximum est de/))).toBe('Le maximum est de 100,00 €.');

		await type('20');
		await fireEvent.click(sender());
		expect(received.map((form) => Object.fromEntries(form))).toEqual([{ amount: '20', refundableShown: '10000', statusShown: 'confirmed' }]);
	});

	it('leaves the amount of a gesture to choose', async () => {
		show({ owed: null, reservation: { status: 'cancelled' } });
		await open();
		expect(field()).toHaveValue('');
		await fireEvent.click(sender());
		expect(received).toEqual([]);
	});

	it('keeps what was typed when it is closed and opened again, and at both places of the page', async () => {
		show();
		await open();
		await type('12,5');
		render(WithToasts, props());
		expect(screen.getAllByRole('textbox', { name: 'Montant à rembourser' }).map((input) => (input as HTMLInputElement).value)).toEqual(['12,50', '12,50']);
		await fireEvent.click(screen.getAllByRole('button', { name: 'Retour' })[0]);
		await fireEvent.click(screen.getAllByRole('button', { name: 'Traiter le remboursement' })[0]);
		expect(screen.getAllByRole('textbox', { name: 'Montant à rembourser' })[0]).toHaveValue('12,50');
	});

	it.each([
		['shares it with the bank card', { giftCard: 2000, bankCard: 8000 }, ['20,00 € reviennent sur la carte cadeau, 23,20 € sur la carte bancaire.', /le client reçoit un email\.$/]],
		['can no longer take its share', { bankCard: 1000, lost: 9000, giftCardRefusal: 'expired' }, ['Carte cadeau expirée : 33,20 € à rendre autrement.', /le client reçoit un email\.$/]],
		['can take nothing of it', { bankCard: 0, lost: 10000, giftCardRefusal: 'cancelled' }, ['Carte cadeau annulée : 43,20 € à rendre autrement.', /Rien ne part d’ici : ce montant sera à rendre autrement, et le client n’est pas prévenu\.$/]],
	])('says where the money goes when a gift card %s', async (_what, held, sentences) => {
		show({ held });
		await open();
		const said = [...document.querySelectorAll('form p')].map(plain);
		for (const sentence of sentences) expect(said).toContainEqual(typeof sentence === 'string' ? sentence : expect.stringMatching(sentence));
	});

	it.each([
		['sms', 'La réservation reste valable. Le remboursement est définitif et le client reçoit un SMS.'],
		['none', 'La réservation reste valable. Le remboursement est définitif. Le client ne sera pas prévenu : appelez-le.'],
	] as const)('promises no email to a guest told by %s', async (guestReach, sentence) => {
		show({ guestReach });
		await open();
		expect(screen.getByText(sentence)).toBeVisible();
	});
});

describe('sent', () => {
	it('says it in a toast, closes, and shows the new figures', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { message: '43,20 € remboursés.' } });
		show();
		await open();
		await fireEvent.click(sender());
		await waitFor(() => expect(toastsShown()).toEqual(['43,20 € remboursés.']));
		expect(update).toHaveBeenCalledOnce();
		expect(document.querySelector('form')).toBeNull();
	});

	it('refused: stays open with the reason in the place of the sentence, and what was typed', async () => {
		answerWith({ type: 'failure', status: 422, location: '/', data: { error: 'Stripe a refusé le remboursement.' } });
		show();
		await open();
		await type('20');
		await fireEvent.click(sender());
		await waitFor(() => expect(screen.getByText('Stripe a refusé le remboursement.')).toBeVisible());
		expect(screen.queryByText(/Le remboursement est définitif/)).toBeNull();
		expect(field()).toHaveValue('20');
		expect(await waitFor(sender)).toBeEnabled();
		expect(refreshAll).toHaveBeenCalledOnce();
		expect(toastsShown()).toEqual([]);
	});

	it('an alert that comes with a refusal does not push the panel down', async () => {
		const changes = { reservation: { status: 'cancelled' } };
		answerWith({ type: 'failure', status: 422, location: '/', data: { error: 'Stripe a refusé le remboursement.' } });
		const { rerender } = show({ ...changes, owed: null });
		await open();
		await type('20');
		vi.mocked(refreshAll).mockImplementationOnce(async () => rerender(props(changes)));
		await fireEvent.click(sender());
		await screen.findByText('Stripe a refusé le remboursement.');
		expect(screen.queryByText(/refusé par Stripe/)).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Retour' }));
		expect(screen.getByText(/refusé par Stripe/)).toBeVisible();
	});

	it('done in part: what is missing is ready to be sent again', async () => {
		answerWith({ type: 'failure', status: 422, location: '/', data: { error: 'Il manque 23,20 €.', refundable: 8000, missing: 2320 } });
		show({ held: { giftCard: 2000, bankCard: 8000 } });
		await open();
		await fireEvent.click(sender());
		await waitFor(() => expect(field()).toHaveValue('23,20'));
		received.length = 0;
		await fireEvent.click(await waitFor(sender));
		expect(Object.fromEntries(received[0])).toEqual({ amount: '23,20', refundableShown: '8000', statusShown: 'confirmed' });
	});

	it('about a Reservation that is no longer what the panel showed: closes, and says why', async () => {
		answerWith({ type: 'failure', status: 422, location: '/', data: { error: 'Cette réservation est déjà annulée.' } });
		const { rerender } = show();
		await open();
		vi.mocked(refreshAll).mockImplementationOnce(async () => rerender(props({ reservation: { status: 'cancelled' }, owed: null })));
		await fireEvent.click(sender());
		await waitFor(() => expect(toastsShown()).toEqual(['Cette réservation est déjà annulée.']));
		expect(document.querySelector('form')).toBeNull();
	});

	it('without an answer: the page and the amount stay, and it says that it can be sent again', async () => {
		answerWith({ type: 'error', error: new Error('Failed to fetch') } as never);
		show();
		await open();
		await fireEvent.click(sender());
		await waitFor(() => expect(screen.getByText('Pas de réseau. Réessayez avec le même montant : il ne partira pas deux fois.')).toBeVisible());
		expect(update).not.toHaveBeenCalled();
		expect(refreshAll).not.toHaveBeenCalled();
		expect(field()).toHaveValue('43,20');
		expect(await waitFor(sender)).toBeEnabled();
	});
});

describe('on the page of the Reservation', () => {
	const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2026-12-20T18:30:00Z', endTime: '2026-12-20T21:30:00Z', event: { titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } };
	const booking = {
		...reservation, accessToken: 'token', isComp: false, quantity: 4, guestName: 'Elio Conti', guestPhone: null, createdAt: '2026-12-08T10:00:00Z',
		totalAmount: 14000, depositAmount: 10000, balanceAmount: 4000, balanceSettledAmount: 2500, giftCardPaidAtDoor: 1500,
		giftCardAmount: 0, giftCardRefunded: 0, giftCardOwedOtherwise: 0, giftCardOwedUpTo: 0, givenOtherwise: [],
		extras: [], checkIns: [], giftCardDoorRedemptions: [], payment: null, session: seating,
		balanceSettledAt: '2026-12-26T19:05:00Z', balanceSettledByName: 'Camille Roussel', lastSettlement: { collected: 2500, giftCard: 1500 },
	};
	const party = { depositPaid: 10000, depositHeld: HELD, checkedIn: 0, availableCapacity: 10, totalCapacity: 10, refundPolicy: null, seatingStart: seating.startTime };
	const page = () => render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...booking }, party, cancellation: null, refundOwed: REFUSED } });
	const undo = async () => {
		await fireEvent.click(screen.getByRole('button', { name: 'Annuler le règlement du solde' }));
		return within(await screen.findByRole('dialog'));
	};

	/** Where the panel is: a class hides it on one of the two sizes. */
	const places = () =>
		screen.queryAllByText(/^Remboursement de/).map((alert) => (alert.closest('.lg\\:hidden') ? 'phone' : alert.closest('.hidden.lg\\:contents') ? 'computer' : 'both'));
	const onPhone = () => within(document.querySelector<HTMLElement>('.lg\\:hidden')!);

	it('has the alert and its panel under the title on a phone, and among the actions on a computer', async () => {
		page();
		expect(places()).toEqual(['phone', 'computer']);
		const title = screen.getByRole('heading', { level: 1 });
		const first = screen.getAllByText(/^Remboursement de/)[0];
		expect(title.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect(first.compareDocumentPosition(screen.getByText('Informations du client')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		await fireEvent.click(onPhone().getByRole('button', { name: 'Traiter le remboursement' }));
		expect(onPhone().getByRole('textbox', { name: 'Montant à rembourser' })).toHaveValue('43,20');
		// A block of the page there, a part of « Actions » here: no level of heading is skipped.
		expect(screen.getAllByRole('heading', { name: 'Traiter le remboursement' }).map((heading) => heading.tagName)).toEqual(['H2', 'H3']);
	});

	it('does not move while it is open, though nothing is owed any more', async () => {
		const data = { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...booking, status: 'cancelled' }, party, cancellation: null, refundOwed: REFUSED as object | null };
		const { rerender } = render(WithToasts, { component: Booking, data });
		await fireEvent.click(onPhone().getByRole('button', { name: 'Traiter le remboursement' }));
		await rerender({ component: Booking, data: { ...data, refundOwed: null } });
		expect(onPhone().getByRole('textbox', { name: 'Montant à rembourser' })).toBeInTheDocument();
	});

	it('is drawn once, among the actions, when nothing is owed', () => {
		render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...booking, status: 'cancelled' }, party, cancellation: null, refundOwed: null } });
		expect(screen.getAllByRole('button', { name: 'Traiter le remboursement' })).toHaveLength(1);
		expect(document.querySelector('.lg\\:hidden')).toBeNull();
	});

	it('says who settled the Balance and when, on the Event’s clock', () => {
		page();
		expect(plain(screen.getByText(/^Solde réglé le/))).toBe('Solde réglé le 26 déc. 2026 à 20 h 05 par Camille Roussel · Annuler');
	});

	it('« Annuler » asks once, says what comes back, and sends which settlement it is', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { message: 'Le règlement du solde est annulé.' } });
		page();
		const dialog = await undo();
		expect(received).toEqual([]);
		expect(plain(dialog.getByText(/seront de nouveau/))).toBe('40,00 € seront de nouveau à régler sur place.');
		expect(plain(dialog.getByText(/carte cadeau/))).toBe('15,00 € reviennent sur la carte cadeau utilisée sur place.');
		await fireEvent.click(dialog.getByRole('button', { name: 'Annuler le règlement' }));
		await waitFor(() => expect(toastsShown()).toEqual(['Le règlement du solde est annulé.']));
		expect(received.map((form) => Object.fromEntries(form))).toEqual([{ settledAt: booking.balanceSettledAt }]);
		expect(update).toHaveBeenCalledOnce();
	});

	it.each([
		['refused', { type: 'failure', status: 400, location: '/', data: { error: 'La carte cadeau ne peut pas être recréditée.' } }, 'La carte cadeau ne peut pas être recréditée.'],
		['without an answer', { type: 'error', error: new Error('Failed to fetch') }, 'Pas de réseau. Réessayez : ce ne sera fait qu’une fois.'],
	])('« Annuler », %s: the window stays and says why', async (_what, answer, text) => {
		answerWith(answer as never);
		page();
		const dialog = await undo();
		await fireEvent.click(dialog.getByRole('button', { name: 'Annuler le règlement' }));
		await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(text));
		expect(update).not.toHaveBeenCalled();
	});
});

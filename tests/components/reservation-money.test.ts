/**
 * The money of a booking, as an Admin reads it on the page of the Reservation:
 * the total, what was paid and what is left, and the button that settles it.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import { AROUND_A_BOOKING, CLIENT_NAME } from './booking-page.ts';
import { answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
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
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2026-12-20T18:30:00Z', endTime: '2026-12-20T21:30:00Z', event: { id: 'e1', titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris', depositType: 'fixed', depositValue: 1675 } };
/** 200,00 €: 67,00 € of Deposit paid online, 133,00 € left for the evening. */
const booking = {
	id: 'r1', accessToken: 'token', status: 'confirmed', isComp: false, quantity: 4, currency: 'EUR', guestName: 'Elio Conti', guestEmail: 'elio@example.com', guestPhone: null,
	createdAt: '2026-12-08T10:00:00Z', totalAmount: 20000, depositAmount: 6700, balanceAmount: 13300, discountAmount: 0, balanceSettledAmount: 0, giftCardPaidAtDoor: 0,
	balanceSettledAt: null as string | null, balanceSettledByName: null, lastSettlement: { collected: 0, giftCard: 0 }, giftCardAmount: 0, giftCardRefunded: 0,
	giftCardOwedOtherwise: 0, giftCardOwedUpTo: 0, givenOtherwise: [], giftCardDoorRedemptions: [] as object[], extras: [], checkIns: [],
	payment: { status: 'succeeded', amount: 6700, refundedAmount: null as number | null, stripePaymentIntentId: 'pi_1', receiptUrl: null } as object | null,
	session: seating,
};
const party = { depositPaid: 6700, depositHeld: { giftCard: 0, bankCard: 6700, lost: 0, giftCardRefusal: null }, checkedIn: 0, availableCapacity: 10, totalCapacity: 20, refundPolicy: null, seatingStart: seating.startTime };

const props = (changes: Partial<typeof booking> = {}) => ({ component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...booking, ...changes }, party, cancellation: null, refundOwed: null } });
const show = (changes?: Partial<typeof booking>) => render(WithToasts, props(changes));
/** The lines as they are read. */
const lines = () => [...screen.getByText('Total', { selector: 'dt' }).closest('dl')!.children].map((line) => [...line.children].map(plain).join(' '));
const due = () => screen.queryByText(/^Solde non réglé/);
const settleButton = () => screen.queryByRole('button', { name: /comme réglé$/ });

describe('« Informations de paiement »', () => {
	it('says the total, what was paid and what is left, and the button names the amount', () => {
		show();
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 67,00 €', 'Reste à régler sur place 133,00 €']);
		expect(plain(due()!)).toBe('Solde non réglé : 133,00 €');
		expect(plain(settleButton()!)).toBe('Marquer 133,00 € comme réglé');
	});

	it('a gift card used online is part of the Deposit', () => {
		show({ giftCardAmount: 5000 });
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 67,00 €', 'Reste à régler sur place 133,00 €']);
		expect(plain(screen.getByText(/^Payé par carte cadeau/))).toBe('Payé par carte cadeau : 50,00 €');
	});

	it('a gift card used at the door is paid on site, and only the rest is asked', () => {
		show({ giftCardPaidAtDoor: 5000, giftCardDoorRedemptions: [{ amount: -5000, createdAt: '2026-12-20T19:00:00Z', maskedCode: '····-AB12' }] });
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 67,00 €', 'Déjà réglé sur place 50,00 €', 'Reste à régler sur place 83,00 €']);
		expect(plain(screen.getByText(/····-AB12/).parentElement!)).toContain('−50,00 €');
		expect(plain(settleButton()!)).toBe('Marquer 83,00 € comme réglé');
	});

	it('settled, then a guest more: only the difference is left', () => {
		show({ totalAmount: 25000, balanceAmount: 18300, balanceSettledAmount: 13300 });
		expect(lines()).toEqual(['Total 250,00 €', 'Acompte payé 67,00 €', 'Déjà réglé sur place 133,00 €', 'Reste à régler sur place 50,00 €']);
		expect(plain(settleButton()!)).toBe('Marquer 50,00 € comme réglé');
	});

	it('settled: nothing left, and nothing to press but « Annuler »', () => {
		show({ balanceSettledAmount: 13300, balanceSettledAt: '2026-12-20T20:00:00Z' });
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 67,00 €', 'Déjà réglé sur place 133,00 €', 'Reste à régler sur place 0,00 €']);
		expect(settleButton()).toBeNull();
		expect(screen.getByRole('button', { name: 'Annuler le règlement du solde' })).toBeVisible();
	});

	it('an invitation costs nothing', () => {
		show({ isComp: true, totalAmount: 0, depositAmount: 0, balanceAmount: 0, payment: null });
		expect(lines()).toEqual(['Total 0,00 €', 'Acompte payé 0,00 €', 'Reste à régler sur place 0,00 €']);
		expect(screen.getByText('Invitation — aucun paiement collecté')).toBeVisible();
	});

	it('a party without a booking paid nothing yet', () => {
		show({ depositAmount: 0, balanceAmount: 20000, payment: null });
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 0,00 €', 'Reste à régler sur place 200,00 €']);
	});

	it('a refund that cancels nothing is said under the lines, which do not change', () => {
		show({ payment: { ...booking.payment, status: 'partially_refunded', refundedAmount: 2000 } });
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 67,00 €', 'Reste à régler sur place 133,00 €']);
		expect(plain(screen.getByText('Montant remboursé').parentElement!)).toBe('Montant remboursé −20,00 €');
	});

	it('nothing is collected for a cancelled booking', () => {
		show({ status: 'cancelled' });
		expect(lines()[2]).toBe('Reste à régler sur place Rien');
		expect(due()).toBeNull();
	});

	it('a cancelled booking still says who settled it, and has nothing left to undo', () => {
		show({ status: 'cancelled', balanceSettledAmount: 13300, balanceSettledAt: '2026-12-20T20:00:00Z' });
		expect(plain(screen.getByText(/^Solde réglé le/))).toBe('Solde réglé le 20 déc. 2026 à 21 h 00');
		expect(screen.queryByRole('button', { name: 'Annuler le règlement du solde' })).toBeNull();
	});

	it('keeps the discount, and writes no amount the English way', () => {
		show({ discountAmount: 1000 });
		expect(plain(screen.getByText('Remise appliquée (déjà déduite)').parentElement!)).toBe('Remise appliquée (déjà déduite) −10,00 €');
		expect(document.body.textContent).not.toMatch(/€\s?\d/);
		expect(screen.queryByText('Statistiques Rapides')).toBeNull();
	});
});

describe('how the Event is paid', () => {
	const paid = (depositType: string, depositValue: number, changes: Partial<typeof booking> = {}) =>
		show({ ...changes, session: { ...seating, event: { ...seating.event, depositType, depositValue } as typeof seating.event } });
	const onSite = () => screen.queryByRole('heading', { name: 'Solde sur place' });

	it('online: nothing about the spot, where nothing is paid', () => {
		paid('percent', 100, { depositAmount: 20000, balanceAmount: 0 });
		expect(lines()).toEqual(['Total 200,00 €', 'Payé en ligne 200,00 €']);
		expect(onSite()).toBeNull();
		expect(screen.queryByText('Rien à régler sur place')).toBeNull();
		expect(screen.getByText('Montant payé en ligne')).toBeVisible();
		expect(document.body.textContent).not.toMatch(/acompte/i);
	});

	it('online: not paid yet, and an invitation', () => {
		paid('percent', 100, { status: 'pending', depositAmount: 20000, balanceAmount: 0, payment: null });
		expect(lines()).toEqual(['Total 200,00 €', 'À payer en ligne (pas encore payé) 200,00 €']);
		cleanup();
		paid('percent', 100, { isComp: true, totalAmount: 0, depositAmount: 0, balanceAmount: 0, payment: null });
		expect(lines()).toEqual(['Total 0,00 €']);
	});

	it('online, a party without a booking: what is left, the button, then what was settled', () => {
		paid('percent', 100, { depositAmount: 0, balanceAmount: 20000, payment: null });
		expect(lines()).toEqual(['Total 200,00 €', 'Reste à régler sur place 200,00 €']);
		expect(plain(due()!)).toBe('Solde non réglé : 200,00 €');
		expect(settleButton()).not.toBeNull();
		cleanup();
		paid('percent', 100, { depositAmount: 0, balanceAmount: 20000, balanceSettledAmount: 20000, balanceSettledAt: '2026-12-20T20:00:00Z', payment: null });
		expect(onSite()).toBeVisible();
		expect(screen.getByRole('button', { name: 'Annuler le règlement du solde' })).toBeVisible();
	});

	it('on the spot: no line of a Deposit of nothing', () => {
		paid('none', 0, { depositAmount: 0, balanceAmount: 20000, payment: null });
		expect(lines()).toEqual(['Total 200,00 €', 'Reste à régler sur place 200,00 €']);
		expect(onSite()).toBeVisible();
	});

	it('on the spot: a Deposit paid before the change keeps its line', () => {
		paid('none', 0);
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 67,00 €', 'Reste à régler sur place 133,00 €']);
	});

	it('a part online: both lines and « Solde sur place », as before', () => {
		paid('percent', 30, { depositAmount: 20000, balanceAmount: 0 });
		expect(lines()).toEqual(['Total 200,00 €', 'Acompte payé 200,00 €', 'Reste à régler sur place 0,00 €']);
		expect(screen.getByText('Rien à régler sur place')).toBeVisible();
	});
});

describe('« Marquer … comme réglé »', () => {
	const press = () => fireEvent.click(settleButton()!);

	it('sends the amount it names, and says it was done', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { message: 'Solde marqué réglé' } });
		show();
		await press();
		await waitFor(() => expect(toastsShown()).toEqual(['Solde marqué réglé']));
		expect(received.map((form) => Object.fromEntries(form))).toEqual([{ amount: '13300' }]);
		expect(update).toHaveBeenCalledOnce();
	});

	it('refused because the amount changed: says why under the button, which now names the new one', async () => {
		const reason = 'Le montant a changé : 218,00 € restent à régler. Rien n’a été marqué.';
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: reason } });
		const { rerender } = show();
		vi.mocked(refreshAll).mockImplementationOnce(async () => rerender(props({ totalAmount: 28500, balanceAmount: 21800 })));
		await press();
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(reason));
		await waitFor(() => expect(settleButton()).toBeEnabled());
		expect(plain(settleButton()!)).toBe('Marquer 218,00 € comme réglé');
		expect(toastsShown()).toEqual([]);
	});

	it('refused because a colleague settled it: the button is gone, a toast says why', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Le solde de cette réservation est déjà réglé.' } });
		const { rerender } = show();
		vi.mocked(refreshAll).mockImplementationOnce(async () => rerender(props({ balanceSettledAmount: 13300, balanceSettledAt: '2026-12-20T20:00:00Z' })));
		await press();
		await waitFor(() => expect(toastsShown()).toEqual(['Le solde de cette réservation est déjà réglé.']));
		expect(settleButton()).toBeNull();
	});

	it('without an answer: the page stays and says it', async () => {
		answerWith({ type: 'error', error: new Error('Failed to fetch') } as never);
		show();
		await press();
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Pas de réseau/));
		expect(update).not.toHaveBeenCalled();
	});
});

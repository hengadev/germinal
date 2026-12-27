/**
 * « Suppléments » on the page of a Reservation: every Extra of the Event, and
 * what the change makes of the money before the click.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ReservationExtras from '../../src/lib/components/admin/ReservationExtras.svelte';
import { forgetExtras } from '../../src/lib/components/admin/extras-form.svelte.ts';
import { answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
	forgetExtras();
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const WINE = { extraId: 'wine', nameFr: 'Accord mets et vins', unit: 'per_person' as const, unitPrice: 3500, quantity: 2, remaining: null as number | null, onSale: true };
const BREAD = { extraId: 'bread', nameFr: 'Pain à emporter', unit: 'per_unit' as const, unitPrice: 1200, quantity: 0, remaining: 4 as number | null, onSale: true };
/** 170,00 € to pay on site, the wine pairing included. */
const reservation = { id: 'r1', status: 'confirmed', isComp: false, quantity: 2, currency: 'EUR', totalAmount: 17000, depositAmount: 0, balanceSettledAmount: 0, giftCardPaidAtDoor: 0 };

const props = (changes: object = {}, extras = [WINE, BREAD]) => ({ component: ReservationExtras, reservation: { ...reservation, ...changes }, extras });
const show = (changes?: object, extras?: (typeof WINE | typeof BREAD)[]) => render(WithToasts, props(changes, extras as never));
const field = (name: string) => screen.getByRole<HTMLInputElement>('spinbutton', { name });
const type = (name: string, value: string) => fireEvent.input(field(name), { target: { value } });
const preview = () => screen.getByText('Nouveau total').closest('[aria-live]')!;
const lines = () => [...preview().children].map(plain);
const button = () => screen.getByRole('button', { name: 'Modifier les suppléments' });
const about = (name: string) => plain(document.getElementById(field(name).getAttribute('aria-describedby')!)!);

describe('« Suppléments »', () => {
	it('lists every Extra with its quantity, 0 included, its price and what is left', () => {
		show();
		expect(field('Accord mets et vins')).toHaveValue(2);
		expect(field('Pain à emporter')).toHaveValue(0);
		expect(about('Accord mets et vins')).toBe('35,00 € / pers.');
		expect(about('Pain à emporter')).toBe('12,00 € / unité Stock restant : 4');
		expect(plain(screen.getByText('Total suppléments').parentElement!)).toBe('Total suppléments 70,00 €');
	});

	it('says that an Extra bought is no longer on sale', () => {
		show({}, [{ ...WINE, onSale: false }]);
		expect(about('Accord mets et vins')).toContain('Plus en vente');
	});

	it('says the new total and amount due while the quantity is typed, and keeps their place before', async () => {
		show();
		expect(preview()).toHaveClass('invisible');
		expect(button()).toBeDisabled();
		await type('Pain à emporter', '1');
		expect(preview()).not.toHaveClass('invisible');
		expect(lines()).toEqual(['Nouveau total 182,00 €', 'Reste à régler sur place 182,00 €']);
		expect(plain(screen.getByText('Total suppléments').parentElement!)).toBe('Total suppléments 82,00 €');
		expect(document.body.textContent).not.toMatch(/€\s?\d/);
	});

	it.each([
		['the terminal', { balanceSettledAmount: 17000 }, ['Déjà réglé sur place 170,00 €', 'À rendre sur place 70,00 €']],
		['the gift card', { giftCardPaidAtDoor: 17000 }, ['Déjà réglé sur place 170,00 €', 'À recréditer sur la carte cadeau 70,00 €']],
		['both', { balanceSettledAmount: 14000, giftCardPaidAtDoor: 3000 }, ['Déjà réglé sur place 170,00 €', 'À recréditer sur la carte cadeau 30,00 €', 'À rendre sur place 40,00 €']],
	])('once settled, says before the click what will be given back by %s', async (_by, paid, expected) => {
		show(paid);
		await type('Accord mets et vins', '0');
		expect(lines()).toEqual(['Nouveau total 100,00 €', ...expected]);
	});

	it('sends what was typed, what was on screen and the figures read, and no price', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { message: 'Suppléments modifiés.' } });
		show();
		await type('Pain à emporter', '1');
		await fireEvent.click(button());
		await waitFor(() => expect(toastsShown()).toEqual(['Suppléments modifiés.']));
		expect(Object.fromEntries(received[0])).toEqual({
			extra_wine: '2', shown_wine: '2', extra_bread: '1', shown_bread: '0',
			expected_total: '18200', expected_collect: '18200', expected_gift: '0', expected_back: '0',
		});
		expect(update).toHaveBeenCalledWith({ reset: false });
	});

	it('refused: says why under the button and keeps what was typed, over the figures read again', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: '« Pain à emporter » n’est plus disponible en quantité suffisante.' } });
		const { rerender } = show();
		await type('Pain à emporter', '3');
		// Meanwhile a colleague added a glass of wine: the untouched field follows.
		vi.mocked(refreshAll).mockImplementationOnce(async () => rerender(props({ totalAmount: 20500 }, [{ ...WINE, quantity: 3 }, { ...BREAD, remaining: 2 }])));
		await fireEvent.click(button());
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('« Pain à emporter » n’est plus disponible'));
		expect(field('Pain à emporter')).toHaveValue(3);
		expect(field('Accord mets et vins')).toHaveValue(3);
		expect(lines()[0]).toBe('Nouveau total 241,00 €');
	});

	it('without an answer: the page and what was typed stay', async () => {
		answerWith({ type: 'error', error: new Error('Failed to fetch') } as never);
		show();
		await type('Pain à emporter', '1');
		await fireEvent.click(button());
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/Pas de réseau/));
		expect(field('Pain à emporter')).toHaveValue(1);
		expect(update).not.toHaveBeenCalled();
	});

	it('sends nothing for a blank field, which is not 0', async () => {
		show();
		await type('Accord mets et vins', '');
		expect(screen.getByRole('alert')).toHaveTextContent('Quantité de 0 à 20.');
		expect(button()).toBeDisabled();
		await fireEvent.submit(button().closest('form')!);
		expect(received).toEqual([]);
	});

	it('keeps what was typed in both copies of the page', async () => {
		show();
		await type('Pain à emporter', '2');
		render(WithToasts, props());
		expect(screen.getAllByRole<HTMLInputElement>('spinbutton', { name: 'Pain à emporter' }).map((input) => input.value)).toEqual(['2', '2']);
	});

	it('asks nothing for an invitation', async () => {
		show({ isComp: true, totalAmount: 0 }, [{ ...BREAD }]);
		expect(screen.getByText('Invitation : rien à payer.')).toBeVisible();
		await type('Pain à emporter', '2');
		expect(lines()).toEqual(['Nouveau total 0,00 €', 'Reste à régler sur place 0,00 €']);
	});

	it('can only be read on a cancelled Reservation', () => {
		show({ status: 'cancelled' });
		expect(screen.queryByRole('spinbutton')).toBeNull();
		expect(screen.getByText(/Accord mets et vins × 2/)).toBeVisible();
		expect(screen.queryByText(/Pain à emporter/)).toBeNull();
	});
});

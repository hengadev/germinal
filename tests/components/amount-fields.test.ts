/**
 * The fields that hold money, when a form is sent: « 85,50 » is 85,50 € whatever the language
 * of the browser, and what is no amount stays in its field, with the reason under it.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CancelRefundSheet from '../../src/lib/components/staff/arrivees/CancelRefundSheet.svelte';
import { closeCancelRefund, openCancelRefund } from '../../src/lib/components/staff/arrivees/cancel-refund.svelte.ts';
import PromoCodes from '../../src/routes/(admin)/admin/events/[id]/PromoCodes.svelte';
import { accept, answerWith, received } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

const REFUSAL = 'Écrivez un montant, par exemple 72,50.';
const PERCENT = 'Écrivez un pourcentage entier, par exemple 15.';
/** What is on screen, whatever the kind of its spaces. */
const text = () => document.body.textContent!.replace(/\s+/g, ' ');
const sent = (name: string) => received.map((form) => form.get(name));

beforeEach(() => {
	// Without animations, which the browser of the tests does not have.
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
	accept('fait');
});
afterEach(() => {
	cleanup();
	closeCancelRefund();
	vi.unstubAllGlobals();
});

describe('an amount to give back', () => {
	const target = { reservationId: 'r1', guestName: 'Greta Olsen', quantity: 2, seatingLabel: '19 h 30', paidOnline: 4000, refundable: 4000, suggested: 4000, currency: 'EUR', guestReach: 'email' as const, collectedOnSite: 0 };
	const field = () => screen.getByLabelText<HTMLInputElement>('Montant à rembourser');

	async function give(amount: string) {
		render(WithToasts, { component: CancelRefundSheet });
		flushSync(() => openCancelRefund('refund', target));
		await fireEvent.input(field(), { target: { value: amount } });
		await fireEvent.click(screen.getByRole('button', { name: /^Rembourser/ }));
	}

	it('is a text field with the decimal keyboard', async () => {
		await give('');
		expect(field()).toHaveAttribute('type', 'text');
		expect(field()).toHaveAttribute('inputmode', 'decimal');
		// Sent empty: nothing goes, and the reason is under the field.
		expect(received).toEqual([]);
		expect(screen.getByText(REFUSAL)).toBeInTheDocument();
	});

	it.each(['12,50', '12.50', '12,50 €'])('is sent as typed when it reads « %s »', async (amount) => {
		await give(amount);
		expect(sent('amount')).toEqual([amount]);
	});

	it.each(['12abc', '1.2.3', '-5', '12,505'])('is not sent when it reads « %s »', async (amount) => {
		await give(amount);
		expect(received).toEqual([]);
		expect(field()).toHaveValue(amount);
		expect(screen.getByText(REFUSAL)).toBeInTheDocument();
		expect(field()).toHaveAttribute('aria-invalid', 'true');
	});

	it('says the most that can be given back, then refuses more in the same place', async () => {
		render(WithToasts, { component: CancelRefundSheet });
		flushSync(() => openCancelRefund('refund', target));
		expect(field()).toHaveAccessibleDescription(/^maximum\s: 40,00\s€$/);
		await fireEvent.input(field(), { target: { value: '400' } });
		await fireEvent.click(screen.getByRole('button', { name: /^Rembourser/ }));
		expect(received).toEqual([]);
		expect(field()).toHaveAccessibleDescription(/^Le maximum est de 40,00\s€\.$/);
	});
});

describe('the promo codes of an Event', () => {
	const code = (expiresAt: string) => ({
		id: 'p1',
		code: 'AUDIT12',
		active: true,
		maxRedemptions: null,
		redemptionCount: 0,
		expiresAt,
		coupon: { name: 'Audit', discountType: 'amount', discountValue: 1250, currency: 'EUR' },
	});
	const draw = (timeZone: string, promoCodes: unknown[] = []) =>
		render(WithToasts, { component: PromoCodes, data: { event: { timeZone, currency: 'EUR' }, promoCodes } });

	it.each([
		['Europe/Paris', '15 janv. 2027 à 23 h 59'],
		['Europe/London', '15 janv. 2027 à 22 h 59'],
	])('shows when a code ends on the clock of an Event in %s', (timeZone, shown) => {
		draw(timeZone, [code('2027-01-15T22:59:00.000Z')]);
		expect(text().replaceAll('\u00a0', ' ')).toContain(shown);
	});

	async function open(kind: 'Pourcentage' | 'Montant fixe') {
		draw('Europe/Paris');
		await fireEvent.click(screen.getByRole('button', { name: 'Nouveau code' }));
		await fireEvent.click(await screen.findByRole('button', { name: kind }));
		await fireEvent.input(screen.getByLabelText(/^Nom interne/), { target: { value: 'Audit' } });
		await fireEvent.input(screen.getByLabelText(/^Code \*/), { target: { value: 'AUDIT12' } });
	}
	const type = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
	const createCode = () => fireEvent.click(screen.getByRole('button', { name: 'Créer le code' }));

	it('sends the cents of an amount', async () => {
		await open('Montant fixe');
		await type(/^Montant/, '12,50');
		await createCode();
		expect(sent('discountValue')).toEqual(['12,50']);
	});

	it('refuses a percentage with a decimal, under its field, and keeps it', async () => {
		await open('Pourcentage');
		await type(/^Pourcentage \(/, '12,5');
		await createCode();
		expect(received).toEqual([]);
		expect(screen.getByLabelText(/^Pourcentage \(/)).toHaveValue('12,5');
		expect(screen.getByText(PERCENT)).toBeInTheDocument();
	});

	it('writes what the server refuses of the reduction under its field', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Le montant doit être supérieur à zéro.', field: 'discountValue' } });
		await open('Montant fixe');
		await type(/^Montant/, '12');
		await createCode();
		expect(await screen.findByText('Le montant doit être supérieur à zéro.')).toHaveAttribute('aria-live', 'polite');
	});
});

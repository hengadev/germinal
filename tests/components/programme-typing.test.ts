/**
 * A price typed for all the Days goes through other prices (« 72 » through « 7 »):
 * the Days that have their own must not be taken for Days that follow.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Pricing from '../../src/routes/(admin)/admin/events/[id]/Pricing.svelte';
import WithToasts from './WithToasts.svelte';

const dinner = (day: number, priceAmount: number) => ({
	serviceId: `dinner-${day}`,
	date: `2099-03-1${day}`,
	kind: 'dinner',
	menuId: null,
	drinkCardId: null,
	priceAmount,
	seatingCount: 1,
	legacySeatings: [],
});

const draw = () =>
	render(WithToasts, {
		component: Pricing as never,
		data: {
			pricing: {
				menus: [],
				services: [dinner(1, 6000), dinner(2, 6000), dinner(3, 700)],
				currency: 'EUR',
				currencyLocked: false,
				deposit: { type: 'percent', value: 100 },
				refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] },
			},
		} as never,
	});

const field = () => document.getElementById('pricing-programme-prog-dinner-price') as HTMLInputElement;
/** What a save would send, a Day at a time, in major units. */
const prices = () =>
	(JSON.parse(document.querySelector<HTMLInputElement>('input[name="pricing"]')!.value).services as { priceAmount: number | null }[]).map(
		(service) => (service.priceAmount === null ? null : service.priceAmount / 100)
	);
const write = (value: string) => fireEvent.input(field(), { target: { value } });
const dinnerTab = () => screen.getByRole('tab', { name: /Dîner/ });

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe('the price of the programme', () => {
	const open = async () => {
		draw();
		await fireEvent.click(dinnerTab());
		field().focus();
	};

	it('typed, erased and typed again, leaves the Day with its own', async () => {
		await open();

		await write('7');
		expect(prices()).toEqual([7, 7, 7]);
		expect(dinnerTab()).not.toHaveTextContent('exception');

		await write('72');
		expect(prices()).toEqual([72, 72, 7]);
		expect(dinnerTab()).toHaveTextContent('1 exception');

		await write('');
		expect(prices()).toEqual([null, null, 7]);
		await write('7');
		await write('72');
		expect(prices()).toEqual([72, 72, 7]);
	});

	it('left on the Day’s own price, then changed again, takes that Day along', async () => {
		await open();
		await write('7');
		field().blur();

		field().focus();
		await write('8');

		expect(prices()).toEqual([8, 8, 8]);
	});

	it('keeps the Day’s own when another window takes the keyboard and gives it back', async () => {
		await open();
		await write('7');
		// The window is left, not the field: it stays the active element.
		await fireEvent.blur(field());
		await fireEvent.focusOut(field());
		expect(document.activeElement).toBe(field());
		await fireEvent.focus(field());
		await fireEvent.focusIn(field());

		await write('72');

		expect(prices()).toEqual([72, 72, 7]);
	});
});

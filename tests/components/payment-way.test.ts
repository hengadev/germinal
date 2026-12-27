/**
 * « Menus & tarifs » shows only what fits how the Event is paid: the line that
 * says it, « Changer », and the buttons « Acompte » and « Remboursement ».
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import Pricing from '../../src/routes/(admin)/admin/events/[id]/Pricing.svelte';
import type { DepositRule } from '../../src/lib/utils/pricing.ts';
import { received } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

const data = (deposit: DepositRule, hasReservations = false, services: object[] = []) => ({
	pricing: {
		menus: [],
		services,
		currency: 'EUR',
		currencyLocked: hasReservations,
		deposit,
		refundPolicy: { type: 'rules', textEn: null, textFr: null, tiers: [{ hoursBefore: 48, percent: 100 }] },
	} as never,
});
const draw = (deposit: DepositRule, hasReservations = false, services: object[] = []) =>
	render(WithToasts, { component: Pricing as never, data: data(deposit, hasReservations, services) });

const ONLINE: DepositRule = { type: 'percent', value: 100 };
const PART: DepositRule = { type: 'percent', value: 40 };
const PER_PERSON: DepositRule = { type: 'fixed', value: 2000 };
const ON_SITE: DepositRule = { type: 'none', value: 0 };
const DINNER = { serviceId: 'dinner', date: '2099-03-12', kind: 'dinner', menuId: null, drinkCardId: null, priceAmount: 7200, seatingCount: 1, legacySeatings: [] };

const plain = (text: string) => text.replace(/\s+/g, ' ').trim();
const line = () => plain(screen.getByRole('button', { name: 'Changer' }).parentElement!.textContent!);
const buttons = () =>
	within(screen.getByRole('toolbar'))
		.getAllByRole('button')
		.map((button) => plain(button.textContent!));
/** The rule the tab would save. */
const posted = () => JSON.parse(document.querySelector<HTMLInputElement>('input[name="pricing"]')!.value);
const change = async (answer: string) => {
	await fireEvent.click(screen.getByRole('button', { name: 'Changer' }));
	await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: answer }));
};

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

describe('each stored rule', () => {
	it.each([
		['everything online', ONLINE, 'Paiement : tout en ligne · Changer', ['Remboursement · jusqu’à 48 h avant']],
		['a percentage', PART, 'Paiement : un acompte en ligne · Changer', ['Acompte · 40 % du prix', 'Remboursement · jusqu’à 48 h avant']],
		['an amount per person', PER_PERSON, 'Paiement : un acompte en ligne · Changer', ['Acompte · 20,00 € / personne', 'Remboursement · jusqu’à 48 h avant']],
		['nothing online', ON_SITE, 'Paiement : tout sur place · Changer', []],
	])('%s: the line, and only the buttons that fit', (_, rule, said, payment) => {
		draw(rule);
		expect(line()).toBe(said);
		expect(buttons()).toEqual(['Créer un menu', 'Créer une carte des boissons', ...payment]);
		expect(posted().deposit).toEqual(rule);
	});

	it('nothing online: the refund rules stay stored', () => {
		draw(ON_SITE);
		expect(posted().refundPolicy).toMatchObject({ type: 'rules', tiers: [{ hoursBefore: 48, percent: 100 }] });
	});

	it.each([
		['online', ONLINE, /^Ce que le convive récupère de son paiement .* le paiement est toujours intégralement remboursé\.$/],
		['a part online', PART, /^Ce que le convive récupère de son acompte .* l’acompte est toujours intégralement remboursé\.$/],
	])('%s: « Remboursement » names what was paid', async (_, rule, said) => {
		draw(rule);
		await fireEvent.click(screen.getByRole('button', { name: /^Remboursement/ }));
		expect(screen.getByRole('dialog', { name: 'Politique de remboursement' })).toHaveAccessibleDescription(said);
	});

	it('« Acompte » asks only the amount, in % du prix or in € par personne, up to 99 %', async () => {
		draw(PART);
		await fireEvent.click(screen.getByRole('button', { name: /^Acompte/ }));
		const window = within(screen.getByRole('dialog', { name: 'Acompte' }));
		expect(window.getAllByRole('radio').map((radio) => plain(radio.parentElement!.textContent!))).toEqual(['% du prix', '€ par personne']);
		const percent = window.getByRole('spinbutton');
		expect(percent).toHaveValue(40);
		expect(percent).toHaveAttribute('max', '99');

		await fireEvent.input(percent, { target: { value: '100' } });
		expect(window.getByText('Écrivez un nombre entier de 1 à 99.')).toBeInTheDocument();
		// Still a Deposit paid in part, and nothing of it is saved.
		expect(line()).toBe('Paiement : un acompte en ligne · Changer');
		expect(posted().deposit).toBeUndefined();

		await fireEvent.click(window.getByRole('radio', { name: '€ par personne' }));
		await fireEvent.input(window.getByRole('textbox'), { target: { value: '15' } });
		expect(posted().deposit).toEqual({ type: 'fixed', value: 1500 });
	});

	it('« Acompte » keeps the place of its example while the amount is wrong', async () => {
		draw(PART, false, [DINNER]);
		await fireEvent.click(screen.getByRole('button', { name: /^Acompte/ }));
		const window = within(screen.getByRole('dialog', { name: 'Acompte' }));
		const example = () => window.getByText(/^Dîner/);
		expect(plain(example().textContent!)).toBe('Dîner 72,00 € → 28,80 € en ligne, 43,20 € sur place');
		expect(example().closest('.invisible')).toBeNull();
		await fireEvent.input(window.getByRole('spinbutton'), { target: { value: '' } });
		expect(example().closest('.invisible')).not.toBeNull();
		await fireEvent.input(window.getByRole('spinbutton'), { target: { value: '50' } });
		expect(plain(example().textContent!)).toBe('Dîner 72,00 € → 36,00 € en ligne, 36,00 € sur place');
		expect(example().closest('.invisible')).toBeNull();
	});
});

describe('« Changer »', () => {
	it('opens the three answers with the one of today marked, and « Annuler » changes nothing', async () => {
		draw(PART);
		await fireEvent.click(screen.getByRole('button', { name: 'Changer' }));
		const window = screen.getByRole('dialog', { name: 'Comment vos clients paient-ils ?' });
		const marked = within(window)
			.getAllByRole('button')
			.filter((button) => button.getAttribute('aria-current') === 'true');
		expect(marked).toHaveLength(1);
		expect(marked[0]).toHaveAccessibleName('Un acompte en ligne, le reste sur place');
		expect(window).not.toHaveAccessibleDescription();
		await fireEvent.click(within(window).getByRole('button', { name: 'Annuler' }));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(posted().deposit).toEqual(PART);
	});

	it('says that the Reservations already made do not change, when there are some', async () => {
		draw(PART, true);
		await fireEvent.click(screen.getByRole('button', { name: 'Changer' }));
		expect(screen.getByRole('dialog')).toHaveAccessibleDescription('Les réservations déjà faites ne changent pas.');
	});

	it.each([
		['a percentage', PART],
		['an amount per person', PER_PERSON],
	])('gives back %s after going to another answer', async (_, rule) => {
		draw(rule);
		await change('Tout en ligne');
		expect(line()).toBe('Paiement : tout en ligne · Changer');
		expect(screen.queryByRole('button', { name: /^Acompte/ })).toBeNull();
		expect(posted().deposit).toEqual(ONLINE);
		await change('Tout sur place');
		expect(screen.queryByRole('button', { name: /^Remboursement/ })).toBeNull();
		expect(posted().deposit).toEqual(ON_SITE);
		await change('Un acompte en ligne, le reste sur place');
		expect(posted().deposit).toEqual(rule);
	});

	it('starts a Deposit at 30 % where none was ever typed', async () => {
		draw(ON_SITE);
		await change('Un acompte en ligne, le reste sur place');
		expect(posted().deposit).toEqual({ type: 'percent', value: 30 });
		expect(buttons()).toContain('Acompte · 30 % du prix');
	});

	it('keeps the amount once another answer is saved and the tab is put back as saved', async () => {
		const { component, rerender } = render(Pricing as never, { data: data(PART) } as never) as never as {
			component: { restore(): void };
			rerender(props: object): Promise<void>;
		};
		await change('Tout en ligne');
		await rerender({ data: data(ONLINE) });
		component.restore();
		await change('Un acompte en ligne, le reste sur place');
		expect(posted().deposit).toEqual(PART);
	});
});

describe('a choice made with « Changer »', () => {
	it('is saved by the tab itself on a Draft', async () => {
		vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
		received.length = 0;
		render(WithToasts, {
			component: EventPage as never,
			data: {
				event: { id: 'e1', titleFr: 'Table d’hiver', visibility: 'draft', timeZone: 'Europe/Paris', media: [] },
				days: [],
				schedule: [],
				reservations: [],
				promoCodes: [],
				hasReservations: false,
				...data(ONLINE),
			},
			form: null,
		});
		// The page is drawn once here: the panel of « Menus & tarifs » is out of view.
		const panel = within(document.getElementById('panel-tarifs')!);
		const press = async (button: HTMLElement) => {
			await fireEvent.pointerDown(button);
			await fireEvent.click(button);
		};
		await press(panel.getByRole('button', { name: 'Changer', hidden: true }));
		await press(panel.getByRole('button', { name: 'Tout sur place', hidden: true }));

		const saved = () => received.map((form) => form.get('pricing')).filter(Boolean).map((pricing) => JSON.parse(String(pricing)).deposit);
		await waitFor(() => expect(saved()).toEqual([ON_SITE]), { timeout: 4000 });
	});
});

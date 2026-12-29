/** The promo codes of an Event: what the table and the card say, and switching off and on. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PromoCodes from '../../src/routes/(admin)/admin/events/[id]/PromoCodes.svelte';
import WithToaster from './WithToaster.svelte';

const { callAction } = vi.hoisted(() => ({ callAction: vi.fn() }));
vi.mock('#lib/staff/call-action.ts', () => ({ callAction }));
vi.mock('$app/navigation', async (original) => ({ ...(await original()), refreshAll: vi.fn() }));

// jsdom moves nothing: an error toast slides in.
Element.prototype.animate = () => ({ cancel() {} }) as never;

afterEach(() => {
	cleanup();
	callAction.mockReset();
});

const LONG = 'Invitation des amis de la maison et de leurs voisins pour le dîner des vendanges tardives';
const spaced = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const pairs = (card: HTMLElement) =>
	within(card).getAllByRole('term').map((term) => [spaced(term.textContent), spaced(term.nextElementSibling?.textContent)]);

const code = (changed: Record<string, unknown> = {}, coupon: Record<string, unknown> = {}) => ({
	id: 'p1', code: 'AUDIT12', active: true, maxRedemptions: null, redemptionCount: 0, expiresAt: null,
	coupon: { name: LONG, discountType: 'amount', discountValue: 1_250_000, currency: 'EUR', ...coupon },
	...changed,
});
const shown = (eventId: string, ...promoCodes: unknown[]) =>
	({ component: PromoCodes as never, data: { event: { id: eventId, timeZone: 'Europe/Paris', currency: 'EUR' }, promoCodes } });
const draw = (...promoCodes: unknown[]) => render(WithToaster, shown('dinner', ...promoCodes));
/** What a button says: the words that only hold its place are left out. */
const says = (button: HTMLElement) => {
	const copy = button.cloneNode(true) as HTMLElement;
	copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
	return spaced(copy.textContent);
};
const card = () => screen.getByRole('article', { name: 'AUDIT12' });
const row = () => within(screen.getByRole('table')).getAllByRole('row')[1];

describe('a promo code, in its row and in its card', () => {
	it('says an amount of 5 figures, and no end', () => {
		draw(code());
		expect(pairs(card())).toEqual([['Réduction', '−12 500,00 €'], ['Utilisations', '0 / ∞'], ['Expiration', '—']]);
		expect(within(card()).getByText(LONG)).toBeInTheDocument();
		expect(within(card()).getByText('Actif')).toBeInTheDocument();
		expect(within(card()).getByRole('button', { name: 'Désactiver' })).toBeInTheDocument();
		for (const said of ['AUDIT12', LONG, '0 / ∞', 'Actif', 'Désactiver']) expect(row()).toHaveTextContent(said);
		expect(spaced(row().textContent)).toContain('−12 500,00 €');
	});

	it.each([
		['Désactivé', { active: false }, 'Réactiver'],
		['Expiré', { expiresAt: '2020-01-01T10:00:00Z' }, null],
		['Expiré', { active: false, expiresAt: '2020-01-01T10:00:00Z' }, null],
		['Épuisé', { maxRedemptions: 2, redemptionCount: 2 }, 'Désactiver'],
		['Épuisé', { active: false, maxRedemptions: 2, redemptionCount: 2 }, null],
	])('« %s » with %o offers %s', (standing, changed, offered) => {
		draw(code(changed, { discountType: 'percent', discountValue: 10 }));
		for (const drawn of [row(), card()]) {
			expect(within(drawn).getByText(standing)).toBeInTheDocument();
			expect(within(drawn).queryAllByRole('button').map(says)).toEqual(offered ? [offered] : []);
			expect(spaced(drawn.textContent)).toContain('−10 %');
		}
	});
});

const sent = () => callAction.mock.calls.map(([action, body]) => [action, body.get('promoCodeId')]);
const off = ['/admin/events/dinner?/deactivatePromoCode', 'p1'];
const on = ['/admin/events/dinner?/reactivatePromoCode', 'p1'];
const press = (name: string) => fireEvent.click(within(card()).getByRole('button', { name }));
const done = { type: 'success', status: 200, data: {} };

describe('switching a code off', () => {
	it('asks nothing, and the toast takes it back', async () => {
		callAction.mockResolvedValue(done);
		draw(code());
		await press('Désactiver');
		await fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
		await waitFor(() => expect(sent()).toEqual([off, on]));
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('takes it back on the same event once another one is open', async () => {
		callAction.mockResolvedValue(done);
		const { rerender } = draw(code());
		await press('Désactiver');
		const back = await screen.findByRole('button', { name: 'Annuler' });
		await rerender(shown('other'));
		await fireEvent.click(back);
		await waitFor(() => expect(sent()).toEqual([off, on]));
	});

	it('keeps the keyboard on the button, which then switches it on', async () => {
		callAction.mockResolvedValue(done);
		const { rerender } = draw(code());
		const button = within(card()).getByRole('button', { name: 'Désactiver' });
		button.focus();
		await fireEvent.click(button);
		await rerender(shown('dinner', code({ active: false })));
		expect(within(card()).getByRole('button', { name: 'Réactiver' })).toHaveFocus();
	});

	it('sends once when pressed twice, in the row and in the card', async () => {
		callAction.mockReturnValue(new Promise(() => {}));
		draw(code());
		await press('Désactiver');
		await fireEvent.click(within(row()).getByRole('button', { name: 'Enregistrement…' }));
		expect(sent()).toEqual([off]);
	});

	it('says why it cannot come back, and offers another code', async () => {
		const error = 'Stripe refuse de réactiver le code AUDIT12 : il reste désactivé. Créez un autre code.';
		callAction.mockResolvedValue({ type: 'failure', status: 400, data: { error, another: true } });
		draw(code({ active: false }));
		await press('Réactiver');
		expect(await screen.findByText(error)).toBeInTheDocument();
		expect(within(card()).getByText('Désactivé')).toBeInTheDocument();
		// The button of the toast comes after that of the panel.
		await fireEvent.click(screen.getAllByRole('button', { name: 'Nouveau code' }).at(-1)!);
		expect(await screen.findByRole('dialog')).toHaveTextContent('Créer un code promotionnel');
	});

	it('says when no answer came', async () => {
		callAction.mockResolvedValue({ type: 'error', error: {} });
		draw(code({ active: false }));
		await press('Réactiver');
		expect(await screen.findByText('Pas de réponse du serveur. Réessayez.')).toBeInTheDocument();
	});
});

/** « Cartes cadeaux » and the page of a card: the dates refused under their field, the question
 * before cancelling, the email sent again. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ListPage from '../../src/routes/(admin)/admin/cartes-cadeaux/+page.svelte';
import CardPage from '../../src/routes/(admin)/admin/cartes-cadeaux/[id]/+page.svelte';
import { answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const card = {
	id: 'c1', code: 'GERM2222AAAA', status: 'active', origin: 'online', initialAmount: 5000, balance: 3500,
	createdAt: '2027-01-02T10:00:00Z', expiresAt: '2099-06-01T10:00:00Z',
	recipientName: 'Ines Roy', recipientEmail: 'ines@exmaple.com', buyerName: 'Paul Roy', buyerEmail: 'paul@example.com',
};
const props = (changes: object = {}) => ({ component: CardPage as never, data: { card: { ...card, ...changes }, ledger: [] }, form: null });
const draw = (changes: object = {}) => render(WithToasts, props(changes));

const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const refusalOf = (input: HTMLElement) => document.getElementById(`${input.id}-refusal`)!;
const succeed = (data: Record<string, unknown>) => answerWith({ type: 'success', status: 200, location: '/', data });
const refuse = (data: Record<string, unknown>) => answerWith({ type: 'failure', status: 400, location: '/', data });

/** Whether the server answers the reading made before the question. */
let reachable = true;
beforeEach(() => {
	received.length = 0;
	reachable = true;
	update.mockClear();
	refreshAll.mockClear();
	vi.stubGlobal('fetch', vi.fn(async () => (reachable ? new Response(null) : Promise.reject(new TypeError('offline')))));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('« Prolonger »', () => {
	const date = () => field('Nouvelle date d’expiration');

	it('offers no day before tomorrow in Paris, and proposes a year after the last day there', () => {
		// 22:30 UTC on 30 December is already 31 December in Paris; the card ends on 29 February.
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-30T23:30:00Z'));
		draw({ expiresAt: '2028-02-29T11:00:00Z' });
		expect(date()).toHaveAttribute('min', '2027-01-01');
		expect(date()).toHaveValue('2029-02-28');
	});

	it('proposes a year after today for a card that has ended', () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
		draw({ expiresAt: '2025-05-01T10:00:00Z' });
		expect(date()).toHaveValue('2027-12-30');
	});

	it('writes the refusal of a date under its field, keeps it, and takes the cursor there', async () => {
		refuse({ extendError: 'Choisissez une date à venir.', field: 'expiresAt' });
		draw();
		await fireEvent.input(date(), { target: { value: '2020-01-01' } });
		await fireEvent.click(button('Prolonger'));
		await waitFor(() => expect(refusalOf(date())).toHaveTextContent('Choisissez une date à venir.'));
		await waitFor(() => expect(date()).toHaveFocus());
		expect(date()).toHaveAttribute('aria-invalid', 'true');
		expect(date()).toHaveValue('2020-01-01');
		expect(update).not.toHaveBeenCalled();
	});

	it('says the new date in a toast', async () => {
		succeed({ extendSuccess: true, message: 'Carte valable jusqu’au 1er juin 2028.' });
		draw();
		await fireEvent.click(button('Prolonger'));
		await waitFor(() => expect(toastsShown()).toEqual(['Carte valable jusqu’au 1er juin 2028.']));
	});
});

describe('« Renvoyer l’email »', () => {
	const address = () => field('Adresse email');

	it('says which email leaves and to whom, and sends to the address corrected', async () => {
		succeed({ resendSuccess: true, message: 'Email envoyé à ines@example.com.' });
		draw();
		expect(address()).toHaveValue('ines@exmaple.com');
		expect(address()).toHaveAccessibleDescription(
			'La carte, avec son code, part à Ines Roy (destinataire). Le reçu de l’acheteur n’est pas renvoyé.'
		);
		await fireEvent.input(address(), { target: { value: 'ines@example.com' } });
		await fireEvent.click(button('Renvoyer l’email'));
		await waitFor(() => expect(toastsShown()).toEqual(['Email envoyé à ines@example.com.']));
		expect(received[0].get('email')).toBe('ines@example.com');
	});

	it('names the buyer when the card went to them', () => {
		draw({ recipientEmail: null });
		expect(address()).toHaveValue('paul@example.com');
		expect(address()).toHaveAccessibleDescription(/part à Paul Roy \(acheteur\)\./);
	});

	it('keeps the address typed when it is refused, under the field or under the button', async () => {
		refuse({ resendError: 'Saisissez une adresse email valide.', field: 'email' });
		draw();
		await fireEvent.input(address(), { target: { value: 'ines@' } });
		await fireEvent.click(button('Renvoyer l’email'));
		await waitFor(() => expect(refusalOf(address())).toHaveTextContent('Saisissez une adresse email valide.'));
		expect(address()).toHaveValue('ines@');

		refuse({ resendError: 'L’email n’est pas parti.' });
		await fireEvent.click(button('Renvoyer l’email'));
		await screen.findByText('L’email n’est pas parti.');
		expect(address()).toHaveValue('ines@');
		expect(toastsShown()).toEqual([]);
	});

	it('gives its reason in its place once the card has expired, and comes back with a new date', async () => {
		const { rerender } = draw({ expiresAt: '2025-06-01T10:00:00Z' });
		expect(screen.queryByRole('button', { name: 'Renvoyer l’email' })).toBeNull();
		expect(screen.getByText(/^Cette carte a expiré, elle était valable jusqu’au 1er juin 2025/)).toBeVisible();
		expect(button('Prolonger')).toBeEnabled();
		await rerender(props());
		expect(button('Renvoyer l’email')).toBeEnabled();
	});

	it('offers no form at all on a cancelled card, and says why', () => {
		draw({ status: 'cancelled' });
		expect(screen.getByText('Cette carte est annulée : sa date ne change plus et son email ne part plus.')).toBeVisible();
		for (const name of ['Prolonger', 'Renvoyer l’email', 'Annuler la carte']) {
			expect(screen.queryByRole('button', { name })).toBeNull();
		}
	});
});

describe('« Annuler la carte »', () => {
	const ask = async () => {
		await fireEvent.click(button('Annuler la carte'));
		return screen.findByRole('dialog', { name: 'Annuler la carte' });
	};
	const lost = (amount: string) =>
		new RegExp(`^Il reste ${amount}\\s€ sur cette carte\\. Ils seront perdus, et l’acheteur ne sera pas remboursé\\. Personne n’est prévenu\\. C’est définitif\\.$`);

	it('reads the page again, then names what is lost, with « Retour »', async () => {
		draw();
		const dialog = await ask();
		expect(refreshAll).toHaveBeenCalled();
		expect(dialog).toHaveAccessibleDescription(lost('35,00'));
		expect(within(dialog).getByRole('button', { name: 'Retour' })).toBeEnabled();
		expect(within(dialog).getByRole('button', { name: 'Annuler la carte' })).toBeEnabled();
	});

	it('asks with what is on screen when the reading fails, without touching the page', async () => {
		reachable = false;
		draw();
		expect(await ask()).toHaveAccessibleDescription(lost('35,00'));
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it('says nothing of an amount for an empty card', async () => {
		draw({ balance: 0 });
		expect(await ask()).toHaveAccessibleDescription('Personne n’est prévenu. C’est définitif.');
	});

	it('names the new amount when the card has been used meanwhile', async () => {
		refuse({ error: 'Le solde de la carte a changé. Rien n’a été annulé.', balance: 2000 });
		draw();
		const dialog = await ask();
		const confirm = () => fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler la carte' }));
		await confirm();
		await waitFor(() => expect(dialog).toHaveAccessibleDescription(lost('20,00')));
		expect(within(dialog).getByRole('alert')).toHaveTextContent('Rien n’a été annulé.');
		await confirm();
		await waitFor(() => expect(received.map((form) => form.get('balance'))).toEqual(['3500', '2000']));
	});
});

describe('« Émettre une carte »', () => {
	const open = async () => {
		render(WithToasts, { component: ListPage as never, data: { cards: [], search: '', status: '' }, form: null });
		await fireEvent.click(button('Émettre une carte'));
	};
	const date = () => field('Expiration (facultatif)');
	const fill = async () => {
		await fireEvent.input(field('Montant (€)'), { target: { value: '50' } });
		await fireEvent.input(field('Prénom du destinataire'), { target: { value: 'Ines' } });
		await fireEvent.input(field('Email du destinataire'), { target: { value: 'ines@example.com' } });
	};
	const send = () => fireEvent.submit(date().form!);

	it('refuses a past date under its field before anything leaves, the window still filled', async () => {
		await open();
		await fill();
		expect(date().min).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(refusalOf(date())).toHaveTextContent('Un an par défaut.');
		await fireEvent.input(date(), { target: { value: '2020-01-01' } });
		await fireEvent.click(button('Émettre la carte'));
		await waitFor(() => expect(refusalOf(date())).toHaveTextContent('Choisissez une date à venir.'));
		expect(received).toHaveLength(0);
		expect(field('Prénom du destinataire')).toHaveValue('Ines');
	});

	it('writes the refusal of the server under the date, the window still filled', async () => {
		refuse({ issueError: 'Choisissez une date à venir.', field: 'expiresAt' });
		await open();
		await fill();
		await send();
		await waitFor(() => expect(refusalOf(date())).toHaveTextContent('Choisissez une date à venir.'));
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		expect(field('Email du destinataire')).toHaveValue('ines@example.com');
	});

	it('says when the email leaves', async () => {
		succeed({ success: true, issuedCode: 'GERM-2222-AAAA' });
		await open();
		await fill();
		await send();
		await waitFor(() => expect(toastsShown()).toEqual(['Carte GERM-2222-AAAA. Son email part dans les deux minutes.']));
	});
});

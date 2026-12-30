/** « Journal technique des paiements »: the question says what Stripe's answer will do. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import PaymentLog from '../../src/routes/(admin)/admin/webhooks/+page.svelte';
import Settings from '../../src/routes/(admin)/admin/settings/+page.svelte';
import { isAdminNavActive } from '../../src/routes/(admin)/admin-nav.ts';
import { accept, received } from './app-forms.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const payment = (next: string | null, status = 'pending') => ({
	id: 'p1', stripePaymentIntentId: 'cs_test_1', status: 'pending', amount: 13000, currency: 'EUR', lastError: null, createdAt: '2026-12-29T13:05:00.000Z', next,
	reservation: { id: 'r1', guestName: 'Alice Fontaine', status, sessionTitle: 'Dîner', eventTitle: 'Table d’hiver' }
});
const draw = (...payments: object[]) => render(WithToasts, { component: PaymentLog as never, data: { payments } });
const table = () => within(screen.getByRole('table'));
const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

beforeEach(() => {
	received.length = 0;
	accept('La réservation est confirmée.');
});

describe('a payment without an answer', () => {
	it.each([
		['confirm', 'pending', 'La réservation sera confirmée comme si Stripe venait de répondre.'],
		['refund', 'expired', 'La réservation n’attend plus ce paiement : il sera remboursé en entier, et le client prévenu.'],
		['note', 'confirmed', 'La réservation est déjà confirmée : le paiement sera noté comme reçu.']
	])('asks in French, and says what will happen (%s)', async (next, status, said) => {
		draw(payment(next, status));
		await fireEvent.click(table().getByRole('button', { name: /^Traiter de nouveau/ }));
		expect(plain(screen.getByRole('dialog'))).toContain(said);
		expect(received).toHaveLength(0);
		await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Traiter de nouveau' }));
		await waitFor(() => expect(toastsShown()).toEqual(['La réservation est confirmée.']));
		expect(received.map((form) => Object.fromEntries(form))).toEqual([{ paymentId: 'p1', next }]);
	});

	it('has its button in the table and on the card, and none when nothing can be done', () => {
		const { unmount } = draw(payment('confirm'));
		expect(screen.getAllByRole('button', { name: /^Traiter de nouveau/ })).toHaveLength(2);
		unmount();
		draw(payment(null, 'expired'));
		expect(screen.queryByRole('button', { name: /^Traiter de nouveau/ })).toBeNull();
		expect(screen.getAllByText('Rien à faire d’ici')).toHaveLength(2);
	});

	it('says in French that nobody paid in time', () => {
		draw({ ...payment('refund', 'expired'), status: 'failed', lastError: 'Reservation expired' });
		expect(screen.getAllByText('La réservation a expiré avant le paiement.')).toHaveLength(2);
		expect(screen.queryByText(/Reservation expired/)).toBeNull();
	});

	it('says so when Stripe has answered for all', () => {
		draw();
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Journal technique des paiements');
		expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Stripe a répondu pour tous les paiements');
	});
});

it('both pages are reached from Paramètres, which stays lit in the menu', () => {
	const settings = { senderEmail: null, giftCardsEnabled: false, maintenanceMode: false };
	render(WithToasts, { component: Settings as never, data: { settings, maintenanceForcedByEnv: false, defaultSender: 'noreply@example.com', contactEmail: 'contact@example.com' } });
	expect(screen.getByRole('link', { name: /^Emails envoyés/ })).toHaveAttribute('href', '/admin/emails');
	expect(screen.getByRole('link', { name: /^Journal technique des paiements/ })).toHaveAttribute('href', '/admin/webhooks');
	for (const page of ['/admin/emails', '/admin/webhooks', '/admin/settings']) expect(isAdminNavActive('/admin/settings', page)).toBe(true);
	expect(isAdminNavActive('/admin/settings', '/admin/events')).toBe(false);
});

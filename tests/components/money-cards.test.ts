/** Below 1024 px the tables of money are cards: every card says what its row says. */
import { cleanup, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ToDo from '../../src/routes/(admin)/admin/a-traiter/+page.svelte';
import GiftCards from '../../src/routes/(admin)/admin/cartes-cadeaux/+page.svelte';
import GiftCard from '../../src/routes/(admin)/admin/cartes-cadeaux/[id]/+page.svelte';

afterEach(cleanup);

const LONG = 'Marie-Antoinette de La Rochefoucauld-Liancourt-Montmorency et ses invités du dîner';
const spaced = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const pairs = (card: HTMLElement) =>
	within(card).getAllByRole('term').map((term) => [spaced(term.textContent), spaced(term.nextElementSibling?.textContent)]);

describe('the card of an alert of À traiter', () => {
	const alert = {
		reservationId: 'r1', kind: 'refund_failed', guestName: LONG, eventTitle: 'Braises', seatingStart: '2026-12-20T19:00:00Z', timeZone: 'Europe/Paris',
		amount: 1_250_000, currency: 'EUR', detail: 'Carte expirée', stripeSays: 'expired_or_canceled_card', guestWasTold: false, href: '/admin/reservations/r1',
	};

	it('says the Guest, the amount, the Event, the date and the reason, and opens the Reservation', () => {
		render(ToDo, { data: { alerts: [alert] } as never });
		const card = screen.getByRole('article', { name: LONG });
		expect(within(card).getByRole('heading', { level: 3 })).toHaveTextContent(LONG);
		expect(pairs(card)).toEqual([
			['Montant', '12 500,00 €'],
			['Séance', '20 déc. 2026 à 20 h 00'],
			['Événement', 'Braises'],
			['Détail', 'Carte expirée Détail expired_or_canceled_card'],
		]);
		expect(within(card).getByRole('link', { name: LONG })).toHaveAttribute('href', '/admin/reservations/r1');
		expect(within(card).getByRole('link', { name: 'Ouvrir' })).toHaveAttribute('href', '/admin/reservations/r1');
	});
});

describe('the card of a gift card', () => {
	const gift = {
		id: 'c1', code: 'ABCDEFGHJKLM', origin: 'admin', status: 'active', recipientName: null, recipientEmail: null,
		initialAmount: 1_000_000, balance: 3500, expiresAt: '2999-12-20T12:00:00Z',
	};

	it('says the code, the status, what is left of what it was worth, and when it ends', () => {
		render(GiftCards, { data: { cards: [gift], search: '', status: '' } as never, form: null });
		const card = screen.getByRole('article');
		const link = within(card).getByRole('link');
		expect(link).toHaveAttribute('href', '/admin/cartes-cadeaux/c1');
		expect(within(card).getByText('Active')).toBeInTheDocument();
		expect(pairs(card)).toEqual([['Solde', '35,00 € sur 10 000,00 €'], ['Destinataire', '—'], ['Expiration', '20 déc. 2999']]);
	});
});

describe('the card of a movement of a gift card', () => {
	const movement = (changes: object) => ({ id: 'm1', createdAt: '2026-12-20T19:00:00Z', reason: 'booking', amount: -1_250_000, reservationId: 'r1', actorName: null, ...changes });
	const card = { id: 'c1', code: 'ABCDEFGHJKLM', origin: 'admin', createdAt: '2026-01-05T12:00:00Z', status: 'active', initialAmount: 2_000_000, balance: 750_000, expiresAt: '2999-12-20T12:00:00Z' };

	it('says the date, the signed amount, the reason, the Reservation and who', () => {
		render(GiftCard, { data: { card, ledger: [movement({})] } as never, form: null });
		const drawn = screen.getByRole('article', { name: /^20\sdéc\.\s2026\sà\s20\sh\s00$/ });
		expect(pairs(drawn)).toEqual([['Montant', '−12 500,00 €'], ['Motif', 'Réservation'], ['Réservation', 'Voir'], ['Par', '—']]);
		expect(within(drawn).getByRole('link', { name: 'Voir' })).toHaveAttribute('href', '/admin/reservations/r1');
	});
});

/** Below 1024 px the tables of money are cards: every card says what its row says. */
import { cleanup, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it } from 'vitest';
import ToDo from '../../src/routes/(admin)/admin/a-traiter/+page.svelte';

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

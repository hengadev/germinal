/** Below 1024 px the tables of money are cards: every card says what its row says. */
import { cleanup, render, screen, within } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ToDo from '../../src/routes/(admin)/admin/a-traiter/+page.svelte';
import EventBilan from '../../src/routes/(admin)/admin/events/[id]/Bilan.svelte';
import Analytics from '../../src/routes/(admin)/admin/analytics/+page.svelte';
import Bilan from '../../src/routes/(admin)/admin/bilan/+page.svelte';
import { summarizeEvent } from '../../src/lib/utils/bilan.ts';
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
		render(ToDo, { data: { alerts: [alert], emails: [] } as never });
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

	it('is one per dispute, when a payment is disputed twice', () => {
		const dispute = (id: string, amount: number) => ({ ...alert, kind: 'dispute_open', amount, detail: 'Fraude', stripeSays: null, href: `https://dashboard.stripe.com/disputes/${id}` });
		render(ToDo, { data: { alerts: [dispute('dp_1', 4000), dispute('dp_2', 2500)], emails: [] } as never });
		const cards = screen.getAllByRole('article', { name: LONG });
		expect(cards.map((card) => pairs(card)[0])).toEqual([['Montant', '40,00 €'], ['Montant', '25,00 €']]);
	});
});

describe('the line of a gift card', () => {
	const gift = {
		id: 'c1', code: 'ABCDEFGHJKLM', origin: 'admin', status: 'active', recipientName: null, recipientEmail: null,
		initialAmount: 1_000_000, balance: 3500, expiresAt: '2999-12-20T12:00:00Z',
	};
	const line = (changes: object = {}) => {
		render(GiftCards, { data: { cards: [{ ...gift, ...changes }], search: '', status: '' } as never, form: null });
		return screen.getByRole('listitem');
	};
	const said = (item: HTMLElement) => item.textContent!.replace(/\s+/g, ' ').trim();

	it('says the code, what is left of what it was worth, where it stands and when it ends', () => {
		const item = line();
		expect(within(item).getByRole('link', { name: 'ABCD-EFGH-JKLM' })).toHaveAttribute('href', '/admin/cartes-cadeaux/c1');
		expect(said(item)).toMatch(/Solde : 35,00\s€ Active\s?·\s?sur 10\s000,00\s€$/);
		expect(said(item)).toContain('Expire le 20 déc. 2999');
		expect(said(item)).toContain('Émise à la main');
	});

	it('names for whom it is, and says in words a card that is over', () => {
		const item = line({ recipientName: 'Alice Fontaine', recipientEmail: 'alice@example.com', balance: 0 });
		expect(said(item)).toContain('Alice Fontaine');
		expect(said(item)).toContain('alice@example.com');
		expect(within(item).getByText('Épuisée')).toBeInTheDocument();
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

describe('the card of an Event of Bilan', () => {
	const summary = summarizeEvent([
		{ eventId: 'e1', date: '2026-12-20', kind: 'dinner', booked: 10, arrived: 0, noShows: 10, walkInGuests: 0, compGuests: 0, totalCapacity: 20 },
	]);
	const event = { id: 'e1', titleFr: LONG, titleEn: null, timeZone: 'Europe/Paris', lastSeatingEnd: new Date('2026-12-20T22:00:00Z'), summary, money: [] };

	it('has the money and the filling in large, and folds the other columns', () => {
		render(Bilan, { data: { periode: 'tout', events: [event], averages: [] } as never });
		const card = screen.getByRole('article', { name: LONG });
		expect(spaced(card.textContent)).toContain('Terminé le 20 déc. 2026');
		expect(pairs(card)).toEqual([
			['Argent', '—'],
			['Remplissage', '—'],
			['Réservés', '10'],
			['Arrivés', 'Pointage non utilisé'],
			['No-shows', 'Pointage non utilisé'],
			['Walk-ins', '0'],
			['Invitations', '0'],
			['Capacité', '20'],
			['No-show', '—'],
		]);
		expect(within(card).getByRole('group')).not.toHaveAttribute('open');
		expect(within(card).getByRole('link', { name: LONG })).toHaveAttribute('href', '/admin/events/e1#bilan');
		expect(screen.getByRole('article', { name: 'Total' })).toBeInTheDocument();
	});
});

describe('the card of an Event of Analytiques', () => {
	const data = {
		range: '30d', period: null, today: '2026-12-29', dailyRevenue: [], paymentStatusBreakdown: [],
		metrics: { paidOnline: [], totalPayments: 0, successfulPayments: 0, failedPayments: 0, refundedPayments: 0, averageReservation: [], placesSold: 0, ticketsInOrders: 0, compPlaces: 0 },
		eventRevenue: [{ rank: 1, eventTitle: LONG, revenue: 1_250_000, currency: 'EUR', places: 120, payments: 60, share: 100 }],
	};

	it('says what was paid online, the places, the orders, the share and the rank', () => {
		render(Analytics, { data: data as never });
		const card = screen.getByRole('article', { name: LONG });
		expect(pairs(card)).toEqual([['Payé en ligne', '12 500,00 €'], ['Part', '100 %'], ['Places', '120'], ['Réservations', '60'], ['Rang', '1']]);
	});
});

describe('the card of a Seating of the « Bilan » of an Event', () => {
	const none = { parties: 0, guests: 0 };
	const seating = { id: 's1', startTime: '2026-12-20T11:30:00Z', booked: 12, arrived: 10, noShows: 2, walkIns: { parties: 1, guests: 3 }, comps: none };
	const attendance = {
		days: [{ date: '2026-12-20', services: [{ kind: 'lunch' as const, seatings: [seating] }] }],
		totals: { booked: 12, arrived: 10, noShows: 2, walkIns: { parties: 1, guests: 3 }, comps: none },
	};

	it('says the day, the hour, the Service and every figure, and the total after', () => {
		render(EventBilan, { data: { event: { timeZone: 'Europe/Paris' }, attendance, over: true, money: [] } });
		const card = screen.getByRole('article', { name: /^Dimanche\s20\sdécembre.*12\sh\s30$/ });
		const figures = [['Réservés', '12'], ['Arrivés', '10'], ['No-shows', '2'], ['Walk-ins', '1 · 3'], ['Invitations', '0 · 0']];
		expect(pairs(card)).toEqual([['Service', 'Déjeuner'], ...figures]);
		expect(pairs(screen.getByRole('article', { name: 'Total événement' }))).toEqual(figures);
	});
});

/**
 * The payment block of the Ticket: what was paid on site and what is left.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { render, screen, cleanup } from '@testing-library/svelte';
import { waitLocale, locale } from 'svelte-i18n';
import { setupI18n } from '../../src/lib/i18n/index.ts';
import { page } from './app-state.ts';
import Ticket from '../../src/routes/(public)/tickets/[token]/+page.svelte';

const event = { id: 'e', titleEn: 'Embers', titleFr: 'Braises', timeZone: 'Europe/Paris' };
const reservation = {
	id: 'r',
	extras: [],
	guestName: 'Alice',
	guestEmail: 'alice@example.com',
	quantity: 4,
	totalAmount: 20000,
	depositAmount: 7000,
	giftCardAmount: 0,
	balanceAmount: 13000,
	paidOnSite: 0,
	balanceToCollect: 13000 as number | null,
	currency: 'EUR',
	status: 'confirmed',
	createdAt: '2099-01-01T00:00:00Z',
	accessToken: 't',
	session: { titleEn: 'Dinner', titleFr: 'Dîner', startTime: '2099-03-12T19:00:00Z', endTime: '2099-03-12T22:00:00Z', event },
	refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] },
	payment: null,
};

const words = {
	fr: { paid: 'Réglé sur place', left: 'Reste à régler sur place', settled: 'Solde réglé' },
	en: { paid: 'Paid at the venue', left: 'Balance due at the venue', settled: 'Balance settled' },
};

/** The payment's lines, each as « label amount ». */
async function lines(lang: 'fr' | 'en', changes: Partial<typeof reservation> = {}) {
	await locale.set(lang);
	render(Ticket, { data: { qrCode: 'data:image/png;base64,', reservation: { ...reservation, ...changes } } } as never);
	const heading = screen.getByRole('heading', { name: /Détails du paiement|Payment details/i });
	return [...heading.parentElement!.querySelectorAll('dl > div')].map((row) =>
		[...row.children].map((cell) => cell.textContent!.replace(/\s+/g, ' ').trim()).join(' | '),
	);
}

const money = (lang: 'fr' | 'en', cents: number) =>
	new Intl.NumberFormat(lang, { style: 'currency', currency: 'EUR' }).format(cents / 100).replace(/\s+/g, ' ');

describe.each(['fr', 'en'] as const)('the payment on the Ticket (%s)', (lang) => {
	const w = words[lang];
	beforeAll(async () => {
		// The Ticket reveals its blocks on scroll: jsdom has nothing to ask.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		setupI18n();
		await waitLocale();
	});
	afterEach(cleanup);

	it('nothing paid on site: the Balance, and nothing about a payment there', async () => {
		const rows = await lines(lang);
		expect(rows).toHaveLength(3);
		expect(rows[2]).toBe(`${w.left} | ${money(lang, 13000)}`);
		expect(rows.join()).not.toContain(w.paid);
	});

	it('a part paid: what was paid, then what is left', async () => {
		const rows = await lines(lang, { paidOnSite: 5000, balanceToCollect: 8000 });
		expect(rows.slice(2)).toEqual([`${w.paid} | ${money(lang, 5000)}`, `${w.left} | ${money(lang, 8000)}`]);
	});

	it('all of it paid: the Balance is settled, nothing is left to pay', async () => {
		const rows = await lines(lang, { paidOnSite: 13000, balanceToCollect: 0 });
		expect(rows.slice(2)).toEqual([`${w.paid} | ${money(lang, 13000)}`, w.settled]);
		expect(rows.join()).not.toContain(w.left);
	});

	it('cancelled: nothing is asked for', async () => {
		const rows = await lines(lang, { status: 'cancelled', balanceToCollect: null });
		expect(rows).toHaveLength(2);
		expect(rows.join()).not.toContain(w.left);
	});

	it('cancelled after a payment on site: what was paid stays, nothing is asked for', async () => {
		const rows = await lines(lang, { status: 'cancelled', paidOnSite: 5000, balanceToCollect: null });
		expect(rows.slice(2)).toEqual([`${w.paid} | ${money(lang, 5000)}`]);
	});

	it('offered: the same lines as before', async () => {
		const rows = await lines(lang, { totalAmount: 0, depositAmount: 0, balanceAmount: 0, balanceToCollect: 0 });
		expect(rows).toHaveLength(1);
		expect(rows[0]).not.toContain(w.paid);
		expect(rows.join()).not.toContain(w.settled);
	});
});

describe.each([
	['fr', 'Paiement réussi !', 'Réservation confirmée !'],
	['en', 'Payment Successful!', 'Booking confirmed!'],
] as const)('back from the booking (%s)', (lang, paid, confirmed) => {
	beforeAll(async () => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		setupI18n();
		await waitLocale();
		page.url = new URL('http://localhost/tickets/t?success=true');
	});
	afterAll(() => {
		page.url = new URL('http://localhost/');
	});
	afterEach(cleanup);

	it('nothing paid online: speaks of the booking, not of a payment', async () => {
		await lines(lang);
		expect(screen.getByText(confirmed)).toBeInTheDocument();
		expect(screen.queryByText(paid)).toBeNull();
	});

	it('paid with a gift card: the payment went through', async () => {
		await lines(lang, { giftCardAmount: 7000 });
		expect(screen.getByText(paid)).toBeInTheDocument();
	});
});

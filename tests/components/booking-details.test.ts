import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { locale, t, waitLocale } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import BookingDetails from '../../src/lib/components/event-page/booking/BookingDetails.svelte';
import { Choice } from '../../src/lib/components/event-page/booking/choice.svelte.ts';
import { setupI18n } from '../../src/lib/i18n/index.ts';
import { eventPage, type PageDay, type Translate } from '../../src/lib/utils/event-page.ts';
import { page } from './app-state.ts';

const menu = { nameFr: 'Menu du foyer', nameEn: 'Hearth menu', courses: [], descriptionEn: null, descriptionFr: null };
const seating = {
	id: 'seating-1',
	startTime: '2099-03-12T19:00:00.000Z',
	endTime: '2099-03-12T22:00:00.000Z',
	priceAmount: 8500,
	currency: 'EUR',
	availableCapacity: 20,
	totalCapacity: 24,
	allowWaitlist: false,
	soldOut: false,
	isPast: false,
	badgeType: 'none',
	bookingRefusal: null,
};
const event = { id: 'e1', timeZone: 'Europe/Paris', titleFr: 'Braises', titleEn: 'Embers', depositType: 'percent', depositValue: 100, coverShowsTitle: false };
const day = (sold: Partial<typeof seating>): PageDay[] => [
	{ date: '2099-03-12', services: [{ kind: 'dinner', menu, drinks: null, priceAmount: 8500, currency: 'EUR', sessions: [{ ...seating, ...sold }] }] },
];

const server = vi.fn<typeof fetch>();
/** What was sent, and where. */
const sent = () => server.mock.calls.map(([url, init]) => [url, JSON.parse(String(init?.body))]);

const phone = () => screen.getByLabelText<HTMLInputElement>(/^(Téléphone|Phone)/);
const book = () => (document.querySelector('form') as HTMLFormElement).requestSubmit();

/** The form of the public page, filled but for the phone number. */
async function draw(lang: 'fr' | 'en' = 'fr', sold: Partial<typeof seating> = {}) {
	await locale.set(lang);
	const view = eventPage(event, day(sold), lang, get(t) as Translate);
	render(BookingDetails, { view, choice: new Choice(() => view, '2099-03-12') });
	const [first, last] = lang === 'fr' ? [/^Prénom/, /^Nom/] : [/^First name/, /^Last name/];
	await fireEvent.input(screen.getByLabelText(first), { target: { value: 'Alice' } });
	await fireEvent.input(screen.getByLabelText(last), { target: { value: 'Martin' } });
	await fireEvent.input(screen.getByLabelText(/^E-?mail/i), { target: { value: 'alice@example.com' } });
}

describe('the phone number of a guest who books', () => {
	beforeAll(async () => {
		// The texts of both languages arrive together: until then, the form shows their keys.
		setupI18n();
		await waitLocale();
	});
	beforeEach(() => {
		page.data = { csrfToken: 'csrf', textMessages: true };
		// Refused, so that the page stays: once accepted, it leaves for the payment.
		server.mockImplementation(async () => Response.json({ error: 'Stop' }, { status: 400 }));
		vi.stubGlobal('fetch', server);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
		page.data = {};
	});

	it('is taken with dots, and sent as it was typed', async () => {
		await draw();
		await fireEvent.input(phone(), { target: { value: '06.12.34.56.78' } });
		await fireEvent.change(phone());
		expect(screen.queryByRole('alert')).toBeNull();

		book();
		await waitFor(() => expect(sent()).toEqual([['/api/reservations/create', expect.objectContaining({ phone: '06.12.34.56.78', notificationPreference: 'both' })]]));
	});

	it.each([
		['fr', 'Ce numéro n’est pas valide. Exemples : 06 12 34 56 78, +44 7700 900123.'],
		['en', 'This number is not valid. Examples: 06 12 34 56 78, +44 7700 900123.'],
	] as const)('is said to be wrong under its field, in the language of the page (%s), and nothing is sent', async (lang, reason) => {
		await draw(lang);
		await fireEvent.input(phone(), { target: { value: '06 12 34' } });
		expect(screen.queryByRole('alert')).toBeNull();

		book();
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(reason));
		expect(phone()).toHaveFocus();
		expect(phone()).toBeInvalid();
		expect(sent()).toEqual([]);

		await fireEvent.input(phone(), { target: { value: '+33 6 12 34 56 78' } });
		expect(screen.queryByRole('alert')).toBeNull();
		book();
		await waitFor(() => expect(sent()).toHaveLength(1));
	});

	it('is checked for the waitlist too', async () => {
		await draw('fr', { availableCapacity: 0, soldOut: true, allowWaitlist: true });
		await fireEvent.input(phone(), { target: { value: '12' } });
		book();
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Ce numéro n’est pas valide.'));
		expect(sent()).toEqual([]);

		await fireEvent.input(phone(), { target: { value: '06.12.34.56.78' } });
		book();
		await waitFor(() => expect(sent()).toEqual([['/api/waitlist/join', expect.objectContaining({ phone: '06.12.34.56.78', notificationPreference: 'both' })]]));
	});

	it.each([
		[true, 'Pour vous écrire aussi par SMS. Hors de France, commencez par +.'],
		[false, 'Pour vous prévenir le jour même, si besoin.'],
	])('is asked for to send texts only where they can leave (%s)', async (textMessages, hint) => {
		page.data = { csrfToken: 'csrf', textMessages };
		await draw();
		expect(screen.getByText(hint)).toBeVisible();
	});
});

/**
 * « Nouvelle invitation », in Admin and in the staff app. In Admin the form asks
 * for what the Ticket needs, an address or a mobile, and says beforehand how it
 * leaves. Each line that comes or goes has its place: nothing moves.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewInvitation from '../../src/routes/(admin)/admin/reservations/new/+page.svelte';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import { AROUND_A_BOOKING, CLIENT_NAME } from './booking-page.ts';
import Invite from '../../src/lib/components/staff/event-menu/Invite.svelte';
import { closeInviteForm, openInviteForm } from '../../src/lib/components/staff/event-menu/invite-form.svelte.ts';
import { answerWith, received, refuse } from './app-forms.ts';
import { goto } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: RegExp, value: string) => fireEvent.input(field(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** What the forms have sent, one field of it. */
const sent = (name: string) => received.map((form) => form.get(name));

beforeEach(() => {
	received.length = 0;
	goto.mockClear();
});
afterEach(() => {
	vi.useRealTimers();
});

describe('in Admin', () => {
	const EMAIL = /^Email de l'invité/;
	const PHONE = /^Téléphone/;
	const SEATING = /^Séance/;

	/** The server has made the invitation, and says how the Ticket left. */
	const created = (message: string, warning?: string) =>
		answerWith({ type: 'success', status: 200, location: '/', data: { success: true, message, warning, reservationId: 'b1' } });

	function open(textMessages = true) {
		const sessions = [
			{ id: 'lunch', label: 'ven. 22 janv., 12:00 — Table d’hiver, déjeuner · 2 places', availableCapacity: 2, priceAmount: 5500, currency: 'EUR' },
			{ id: 'dinner', label: 'ven. 22 janv., 19:30 — Table d’hiver, dîner · sans limite', availableCapacity: null, priceAmount: null, currency: 'EUR' },
		];
		render(WithToasts, { component: NewInvitation, form: null, data: { sessions, textMessages } });
	}
	const choose = (label: RegExp, value: string) => fireEvent.change(field(label), { target: { value } });
	const box = () => screen.queryByRole('checkbox', { name: 'Envoyer aussi le billet par SMS' });

	/** The form of Alice, but for the address and the number. */
	async function fill() {
		await choose(SEATING, 'lunch');
		await type(/^Prénom/, 'Alice');
		await type(/^Nom\b/, 'Martin');
	}
	const create = () => press("Créer l'invitation");

	it('keeps the allergy typed, and says under the box that it has to be ticked', async () => {
		open();
		await fill();
		await type(EMAIL, 'alice@example.com');
		await type(/^Allergies ou régime$/, 'Arachides');
		const tick = screen.getByRole('checkbox', { name: /^Le client accepte que cette information/ });
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Cochez la case pour enregistrer cette information.', field: 'dietaryConsent' } });
		await create();

		await waitFor(() => expect(tick).toHaveAccessibleDescription('Cochez la case pour enregistrer cette information.'));
		expect(field(/^Allergies ou régime$/)).toHaveValue('Arachides');
		expect(sent('dietary')).toEqual(['Arachides']);
	});

	it('asks for an address, until a mobile is typed: then either is enough', async () => {
		open();
		await fill();
		expect(field(EMAIL)).toBeRequired();
		expect(field(EMAIL)).toHaveAccessibleDescription('Pas d’email ? Un mobile suffit.');
		// Sent with neither, the form stays: the address is missing, not the number.
		await create();
		expect(received).toEqual([]);
		expect(field(PHONE)).toHaveAccessibleDescription('');

		await type(PHONE, '06.12.34.56.78');
		expect(field(EMAIL)).not.toBeRequired();
		expect(field(EMAIL)).toHaveAccessibleDescription('');
		expect(field(PHONE)).toHaveAccessibleDescription('Le billet part à ce numéro, par SMS.');

		await type(PHONE, '');
		await type(EMAIL, 'alice@example.com');
		expect(field(EMAIL)).toBeRequired();
		expect(field(EMAIL)).toHaveAccessibleDescription('Le billet part à cette adresse.');
	});

	it('with both, offers to send the text too: ticked, to untick', async () => {
		created('Le billet est envoyé.');
		open();
		await fill();
		await type(EMAIL, 'alice@example.com');
		expect(box()).toBeNull();
		await type(PHONE, '06.12.34.56.78');
		expect(box()).toBeChecked();
		await create();
		await fireEvent.click(box()!);
		await create();

		await waitFor(() => expect(sent('alsoByText')).toEqual(['on', null]));
	});

	it('lets the form leave with a mobile alone', async () => {
		created('Le billet est envoyé.');
		open();
		await fill();
		await type(PHONE, '06.12.34.56.78');
		await create();
		await waitFor(() => expect(sent('phone')).toEqual(['06.12.34.56.78']));
		expect(sent('email')).toEqual(['']);
	});

	it('takes a landline next to an address, and refuses it alone, with the reason under it', async () => {
		created('Le billet est envoyé.');
		open();
		await fill();
		await type(PHONE, '01 42 68 53 00');
		await create();
		expect(field(PHONE)).toHaveAccessibleDescription('Un fixe ne reçoit pas de SMS : il faut un mobile.');
		expect(received).toEqual([]);

		await type(EMAIL, 'alice@example.com');
		expect(field(PHONE)).toHaveAccessibleDescription('');
		expect(box()).toBeNull();
		await create();
		await waitFor(() => expect(sent('phone')).toEqual(['01 42 68 53 00']));
	});

	it('speaks of no text where texts are off', async () => {
		open(false);
		expect(field(EMAIL)).toHaveAccessibleDescription('Le billet part à cette adresse.');
		await type(PHONE, '06.12.34.56.78');
		expect(field(EMAIL)).toBeRequired();
		expect(field(PHONE)).toHaveAccessibleDescription('');
		await type(EMAIL, 'alice@example.com');
		expect(box()).toBeNull();
	});

	it('asks for one of the two names, not for both', async () => {
		open();
		expect(screen.getByText(/^Prénom/)).toHaveTextContent('Prénom *');
		expect(screen.getByText(/^Nom\b/)).toHaveTextContent('Nom *');
		expect(field(/^Prénom/)).toBeRequired();
		expect(field(/^Nom\b/)).toBeRequired();

		await type(/^Prénom/, 'Alice');
		expect(field(/^Nom\b/)).not.toBeRequired();
		expect(screen.getByText(/^Nom\b/)).toHaveTextContent(/^Nom$/);

		await type(/^Prénom/, ' ');
		await type(/^Nom\b/, 'Martin');
		expect(field(/^Prénom/)).not.toBeRequired();
		expect(screen.getByText(/^Prénom/)).toHaveTextContent(/^Prénom$/);
	});

	it('says under the seating what is offered, and what goes over, on a line that keeps its place', async () => {
		open();
		const line = field(SEATING).nextElementSibling!;
		expect(line).toHaveTextContent('');
		expect(line).toHaveClass('min-h-10', 'sm:min-h-5');

		await choose(SEATING, 'lunch');
		expect(line).toHaveTextContent(/^Offert, au lieu de 55,00 € par personne\.$/);
		await type(/^Quantité/, '3');
		expect(line).toHaveTextContent(/^1 place au-delà de la capacité\. Offert, au lieu de 55,00 € par personne\.$/);
		await choose(SEATING, 'dinner');
		expect(line).toHaveTextContent('Offert. Ce repas n’a pas encore de prix.');
		expect(line).not.toHaveTextContent('au-delà');
	});

	it('sends the language of the ticket: French, unless English is picked', async () => {
		created('Le billet est envoyé.');
		open();
		await fill();
		await type(EMAIL, 'alice@example.com');
		await create();
		await choose(/^Langue du billet/, 'en');
		await create();
		await waitFor(() => expect(sent('locale')).toEqual(['fr', 'en']));
	});

	it('then opens the booking, and says how the ticket left', async () => {
		created('Le billet de Alice Martin est envoyé par SMS au +33 6 12 34 56 78.');
		open();
		await fill();
		await type(PHONE, '06.12.34.56.78');
		await create();

		await waitFor(() => expect(goto).toHaveBeenCalledExactlyOnceWith('/admin/reservations/b1', { replace: true }));
		expect(screen.getByRole('listitem', { name: 'Invitation créée' })).toHaveTextContent('envoyé par SMS au +33 6 12 34 56 78');
	});

	it('or that a message did not leave, for long enough to read it', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		created('Le billet de Alice Martin est envoyé par email à alice@example.com seulement.', 'Le SMS n’est pas parti');
		open();
		await fill();
		await type(EMAIL, 'alice@example.com');
		await create();

		await waitFor(() => expect(screen.getByRole('listitem', { name: 'Le SMS n’est pas parti' })).toHaveTextContent('seulement'));
		expect(goto).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(toastsShown()).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(3_000);
		expect(toastsShown()).toEqual([]);
	});

	it('keeps what was typed when the server refuses, and gives the reason without moving the form', async () => {
		refuse('Cette séance a déjà commencé.');
		open();
		await fill();
		await type(EMAIL, 'alice@example.com');
		// Under the button, at a place kept for it.
		const place = screen.getByRole('alert');
		expect(place).toHaveTextContent('');
		await create();

		await waitFor(() => expect(place).toHaveTextContent('Cette séance a déjà commencé.'));
		expect(toastsShown()).toEqual([]);
		expect(field(EMAIL)).toHaveValue('alice@example.com');
		expect(goto).not.toHaveBeenCalled();
	});
});

describe('the page of a booking', () => {
	it('says what a gift card paid, and gives it back like a bank card', async () => {
		const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2027-01-22T18:30:00Z', endTime: '2027-01-22T21:30:00Z', event: { titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } };
		const reservation = {
			id: 'b1000000', accessToken: 'token', status: 'confirmed', isComp: false, quantity: 4, currency: 'EUR',
			guestName: 'Alice Martin', guestEmail: 'alice@example.com', guestPhone: null, createdAt: '2027-01-08T10:00:00Z',
			totalAmount: 24000, depositAmount: 12000, balanceAmount: 12000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0,
			giftCardAmount: 12000, giftCardRefunded: 0, giftCardOwedOtherwise: 0, extras: [], checkIns: [], giftCardDoorRedemptions: [],
			payment: null, session: seating,
		};
		const party = {
			depositPaid: 12000, depositHeld: { giftCard: 12000, bankCard: 0, lost: 0, giftCardRefusal: null },
			checkedIn: 0, availableCapacity: 10, totalCapacity: 10, refundPolicy: null, seatingStart: seating.startTime,
		};
		render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...reservation }, party, cancellation: null } });
		expect(screen.getByText(/^Payé par carte cadeau :/).textContent!.replace(/\s+/g, ' ').trim()).toBe('Payé par carte cadeau : 120,00 €');
		expect(screen.queryByText(/Aucune information de paiement/)).toBeNull();
		cleanup();

		// Cancelled without a refund, it can still be given back, as for a bank card.
		render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...reservation, status: 'cancelled' }, party, cancellation: null } });
		expect(screen.getByRole('button', { name: 'Traiter le remboursement' })).toBeVisible();
	});

	it.each([
		['the French address first', { locationFr: '12, rue des Lilas; Paris', locationEn: '12 Lilac Street' }, '12, rue des Lilas; Paris'],
		['the English one where there is no French', { locationFr: null, locationEn: '12 Lilac Street' }, '12 Lilac Street'],
		['nothing without any address', { locationFr: null, locationEn: null }, ''],
	])('gives as « Lieu » %s', (_what, address, shown) => {
		vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));
		const seating = {
			name: 'Dinner', eventName: 'Winter table', startTime: '2027-01-22T18:30:00Z', endTime: '2027-01-22T21:30:00Z',
			event: { ...address, timeZone: 'Europe/Paris' },
		};
		const reservation = {
			id: 'b1000000', accessToken: 'token', status: 'confirmed', isComp: true, quantity: 1, currency: 'EUR',
			guestName: 'Alice Martin', guestEmail: 'alice@example.com', guestPhone: null, createdAt: '2027-01-08T10:00:00Z',
			totalAmount: 0, depositAmount: 0, balanceAmount: 0, extras: [], checkIns: [], giftCardDoorRedemptions: [],
			payment: null, session: seating,
		};
		const depositHeld = { giftCard: 0, bankCard: 0, lost: 0, giftCardRefusal: null };
		const party = { depositPaid: 0, depositHeld, checkedIn: 0, availableCapacity: 10, totalCapacity: 10, seatingStart: seating.startTime };
		render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...reservation }, party, cancellation: null } });
		expect(screen.getByText('Lieu').nextElementSibling!.textContent).toBe(shown);
	});

	it.each([
		['an address', 'alice@example.com', 1],
		['no address', null, 0],
	])('of a guest with %s', async (_what, guestEmail, lines) => {
		vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));
		const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2027-01-22T18:30:00Z', endTime: '2027-01-22T21:30:00Z', event: { titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } };
		const reservation = {
			id: 'b1000000', accessToken: 'token', status: 'confirmed', isComp: true, quantity: 1, currency: 'EUR',
			guestName: 'Alice Martin', guestEmail, guestPhone: '06 12 34 56 78', createdAt: '2027-01-08T10:00:00Z',
			totalAmount: 0, depositAmount: 0, balanceAmount: 0, extras: [], checkIns: [], giftCardDoorRedemptions: [],
			payment: null, session: seating,
		};
		const depositHeld = { giftCard: 0, bankCard: 0, lost: 0, giftCardRefusal: null };
		const party = { depositPaid: 0, depositHeld, checkedIn: 0, availableCapacity: 10, totalCapacity: 10, seatingStart: seating.startTime };
		render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...reservation }, party, cancellation: null } });
		expect(screen.getByText('06 12 34 56 78')).toBeVisible();
		expect(screen.queryAllByText('Email')).toHaveLength(lines);
	});
});

describe('in the staff app', () => {
	const server = vi.fn<typeof fetch>();
	beforeEach(() => {
		// Without animations, which the browser of the tests does not have.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		server.mockImplementation(async (_action, init) => {
			received.push(init!.body as FormData);
			return Response.json({ type: 'success', status: 200, data: { invited: true, message: 'Invitation créée' } });
		});
		vi.stubGlobal('fetch', server);
	});
	afterEach(() => {
		closeInviteForm();
		vi.unstubAllGlobals();
	});

	it('the language of the ticket is French, or English for this guest and no other', async () => {
		const start = '2099-01-22T18:30:00Z';
		render(WithToasts, { component: Invite, timeZone: 'Europe/Paris', seatings: [{ id: 's1', dayDate: '2099-01-22', serviceKind: 'dinner', startTime: start, remaining: 20 }] });
		const french = () => screen.findByRole('radio', { name: 'Français' });
		async function invite(name: string) {
			await type(/^Prénom/, name);
			await type(/^Email/, `${name}@example.com`);
			await press('Envoyer l’invitation');
		}

		openInviteForm();
		expect(await french()).toBeChecked();
		await fireEvent.click(screen.getByRole('radio', { name: 'Anglais' }));
		await invite('alice');
		await waitFor(() => expect(sent('locale')).toEqual(['en']));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

		openInviteForm();
		expect(await french()).toBeChecked();
		await invite('bruno');
		await waitFor(() => expect(sent('locale')).toEqual(['en', 'fr']));
	});
});

/**
 * Who booked, on the page of a Reservation: calling and writing in one tap, the form that corrects
 * it, and « Renvoyer le billet », which asks before anything leaves. The page of a client calls
 * and writes too.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import Client from '../../src/routes/(admin)/admin/clients/[key]/+page.svelte';
import Journal from '../../src/routes/(admin)/admin/audit-log/+page.svelte';
import { answerWith, received, update } from './app-forms.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	received.length = 0;
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

const ALLERGY = 'Allergie aux arachides (1 personne)';
const client = {
	id: '606aa1b0-0000-4000-8000-000000000000', accessToken: 'token', status: 'confirmed', isComp: true, quantity: 2, currency: 'EUR',
	guestName: 'Greta Olsen', firstName: 'Greta', lastName: 'Olsen', guestEmail: 'greta@example.com' as string | null, guestPhone: null as string | null,
	dietaryRequirements: null as string | null, dietaryConsentAt: null as string | null, erased: false, createdAt: '2026-12-08T10:00:00Z',
	totalAmount: 0, depositAmount: 0, balanceAmount: 0, discountAmount: 0, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, giftCardAmount: 0,
	giftCardOwedOtherwise: 0, giftCardOwedUpTo: 0, givenOtherwise: [], refusedClosed: [], giftCardDoorRedemptions: [], extras: [], checkIns: [],
	payment: null,
	session: { name: 'Dinner', eventName: 'Winter table', startTime: '2027-01-22T18:30:00Z', endTime: '2027-01-22T21:30:00Z', event: { id: 'e1', titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } },
};
const party = { depositPaid: 0, depositHeld: { giftCard: 0, bankCard: 0, lost: 0, giftCardRefusal: null }, checkedIn: 0, availableCapacity: 10, totalCapacity: 10, seatingStart: client.session.startTime };

type Ticket = { resendable: boolean; ways: { email: string | null; sms: string | null }; lastSent: { at: string; by: string | null } | null };
function props(changes: Partial<typeof client> = {}, ticket: Partial<Ticket> = {}, more: { tags?: string[]; guestKey?: string | null } = {}) {
	const reservation = { ...client, ...changes };
	return {
		component: Booking,
		data: {
			reservation, party, cancellation: null, refundOwed: null, tags: [] as string[], guestKey: 'Z3JldGE' as string | null, ...more,
			ticket: { resendable: true, ways: { email: reservation.guestEmail, sms: null }, lastSent: null, ...ticket },
		},
	};
}
const show = (...args: Parameters<typeof props>) => render(WithToasts, props(...args));

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label, { exact: true });
const type = (label: string, value: string) => fireEvent.input(field(label), { target: { value } });
const BOX = 'Le client accepte que cette information soit conservée jusqu’à 30 jours après la séance.';
const box = () => screen.getByRole<HTMLInputElement>('checkbox', { name: BOX });
const link = (name: string) => screen.queryByRole('link', { name });
const spaces = (text: string) => text.replace(/\s+/g, ' ').trim();
const refused = (field: string, error: string) =>
	answerWith({ type: 'failure', status: 400, location: '/', data: { error, field } });
const accepted = (data: object) => answerWith({ type: 'success', status: 200, location: '/', data: { message: 'Informations enregistrées.', ...data } });

describe('who booked', () => {
	it('gives the title, the number under it, the client’s page and their tags', () => {
		show({}, {}, { tags: ['VIP', 'Presse'] });
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Greta Olsen');
		expect(screen.getByText('Réservation 606AA1B0')).toBeVisible();
		expect(within(screen.getByRole('heading', { level: 1 })).getByRole('link')).toHaveAttribute('href', '/admin/clients/Z3JldGE');
		expect(screen.getByText('VIP')).toBeVisible();
		expect(screen.getByText('Presse')).toBeVisible();
	});

	it('writes and calls in one tap, and counts the people', () => {
		show({ guestPhone: '06 12 34 56 78' });
		expect(link('greta@example.com')).toHaveAttribute('href', 'mailto:greta@example.com');
		expect(link('06 12 34 56 78')).toHaveAttribute('href', 'tel:+33612345678');
		expect(screen.getByText('2 personnes')).toBeVisible();
	});

	it('has no page to lead to without an email', () => {
		show({ guestEmail: null }, {}, { guestKey: null });
		expect(within(screen.getByRole('heading', { level: 1 })).queryByRole('link')).toBeNull();
	});

	it('says that they were erased, and offers neither to write to them nor to correct them', () => {
		show({ guestName: 'Anonymised', guestEmail: 'anonymised@invalid', erased: true }, { resendable: false }, { guestKey: null });
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Client effacé');
		expect(screen.getByText('Le nom, l’email et le téléphone de ce client ont été effacés.')).toBeVisible();
		expect(screen.queryByRole('button', { name: 'Modifier' })).toBeNull();
		expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
		expect(document.body.textContent).not.toMatch(/anonymised/i);
	});

	it('opens the Ticket in a new tab, for a confirmed Reservation only', () => {
		show();
		expect(link('Ouvrir le billet du client')).toHaveAttribute('href', '/tickets/token');
		expect(link('Ouvrir le billet du client')).toHaveAttribute('target', '_blank');
		for (const gone of ['Voir le Billet Public', 'Imprimer le Billet', 'Ajouter au Calendrier']) {
			expect(screen.queryByText(gone)).toBeNull();
		}
		cleanup();

		show({ status: 'cancelled' }, { resendable: false });
		expect(link('Ouvrir le billet du client')).toBeNull();
		expect(screen.queryByText('QR Code du Billet')).toBeNull();
	});
});

describe('« Modifier »', () => {
	it('opens the fields as they are', async () => {
		show({ dietaryRequirements: ALLERGY, dietaryConsentAt: '2026-12-08T10:00:00Z', guestPhone: '06 12 34 56 78' });
		await press('Modifier');
		expect(screen.getByRole('heading', { name: 'Modifier les informations du client' })).toBeVisible();
		expect(['Prénom', 'Nom', 'Email', 'Téléphone', 'Allergies ou régime'].map((label) => field(label).value))
			.toEqual(['Greta', 'Olsen', 'greta@example.com', '06 12 34 56 78', ALLERGY]);
		expect(box()).toBeChecked();
	});

	it('sends what was typed beside what was shown', async () => {
		show();
		await press('Modifier');
		await type('Nom', 'Olsson');
		await type('Allergies ou régime', ALLERGY);
		await fireEvent.click(box());
		accepted({ emailChanged: false });
		await press('Enregistrer');

		await waitFor(() => expect(toastsShown()).toEqual(['Informations enregistrées.']));
		expect(Object.fromEntries(received[0])).toMatchObject({
			lastName: 'Olsson', shown_lastName: 'Olsen', dietary: ALLERGY, shown_dietary: '', dietaryConsent: 'on',
		});
		expect(screen.queryByRole('button', { name: 'Renvoyer le billet à cette adresse' })).toBeNull();
	});

	it('keeps what was typed after a refusal, said under its field', async () => {
		show();
		await press('Modifier');
		await type('Allergies ou régime', ALLERGY);
		refused('dietaryConsent', 'Cochez la case pour enregistrer cette information.');
		await press('Enregistrer');

		await waitFor(() => expect(box()).toHaveAccessibleDescription('Cochez la case pour enregistrer cette information.'));
		expect(field('Allergies ou régime').value).toBe(ALLERGY);

		await type('Email', 'greta@');
		refused('email', 'Adresse email non valide.');
		await press('Enregistrer');
		await waitFor(() => expect(field('Email')).toHaveAccessibleDescription('Adresse email non valide.'));
		expect(field('Email').value).toBe('greta@');
		expect(toastsShown()).toEqual([]);
	});

	it('keeps what was typed without an answer', async () => {
		show();
		await press('Modifier');
		await type('Nom', 'Olsson');
		answerWith({ type: 'error', error: new Error('offline') } as never);
		await press('Enregistrer');

		await waitFor(() => expect(screen.getByText(/Votre texte est toujours là/)).toBeVisible());
		expect(field('Nom').value).toBe('Olsson');
	});

	it('« Annuler » puts the old values back', async () => {
		show();
		await press('Modifier');
		await type('Nom', 'Olsson');
		await type('Allergies ou régime', ALLERGY);
		await press('Annuler');

		expect(screen.getByText('Greta Olsen', { selector: 'div' })).toBeVisible();
		expect(screen.getByRole('button', { name: 'Modifier' })).toHaveFocus();
		await press('Modifier');
		expect([field('Nom').value, field('Allergies ou régime').value]).toEqual(['Olsen', '']);
		expect(received).toEqual([]);
	});

	it('after a new address, offers to send the Ticket there, and sends nothing by itself', async () => {
		const { rerender } = show();
		await press('Modifier');
		await type('Email', 'helene@example.com');
		accepted({ emailChanged: true, email: 'helene@example.com' });
		update.mockImplementationOnce(async () => rerender(props({ guestEmail: 'helene@example.com' })));
		await press('Enregistrer');

		await waitFor(() => expect(screen.getByRole('button', { name: 'Renvoyer le billet à cette adresse' })).toBeVisible());
		expect(toastsShown()).toEqual(['Informations enregistrées.']);
		expect(received).toHaveLength(1);

		await press('Renvoyer le billet à cette adresse');
		expect(spaces(screen.getByRole('dialog').textContent!)).toContain('Envoyer le billet à helene@example.com ?');
		expect(received).toHaveLength(1);
	});
});

describe('« Renvoyer le billet »', () => {
	const dialog = () => within(screen.getByRole('dialog'));

	it('asks once, then says where it went', async () => {
		show();
		await press('Renvoyer le billet');
		expect(spaces(screen.getByRole('dialog').textContent!)).toContain('Envoyer le billet à greta@example.com ?');
		expect(dialog().getByRole('button', { name: 'Annuler' })).toBeVisible();
		expect(received).toEqual([]);

		answerWith({ type: 'success', status: 200, location: '/', data: { message: 'Billet envoyé à greta@example.com' } });
		await fireEvent.click(dialog().getByRole('button', { name: 'Envoyer' }));

		await waitFor(() => expect(toastsShown()).toEqual(['Billet envoyé à greta@example.com']));
		expect(received).toHaveLength(1);
	});

	it('names the number of a Guest without an email', async () => {
		show({ guestEmail: null, guestPhone: '0612345678' }, { ways: { email: null, sms: '0612345678' } });
		await press('Renvoyer le billet');
		expect(spaces(screen.getByRole('dialog').textContent!)).toContain('Envoyer le billet par SMS au 06 12 34 56 78 ?');
	});

	it('says that a text leaves too', async () => {
		show({ guestPhone: '06 12 34 56 78' }, { ways: { email: 'greta@example.com', sms: '06 12 34 56 78' } });
		await press('Renvoyer le billet');
		expect(spaces(screen.getByRole('dialog').textContent!)).toContain('Un SMS au 06 12 34 56 78 le lui signale aussi.');
	});

	it('stays, and says that the Ticket did not leave', async () => {
		show();
		await press('Renvoyer le billet');
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Le billet n’est pas parti.' } });
		await fireEvent.click(dialog().getByRole('button', { name: 'Envoyer' }));

		await waitFor(() => expect(dialog().getByRole('alert')).toHaveTextContent('Le billet n’est pas parti.'));
	});

	it('says under the button when it last left, and who sent it', () => {
		show({}, { lastSent: { at: '2026-12-29T12:05:00Z', by: 'Camille Roussel' } });
		const under = screen.getByRole('button', { name: 'Renvoyer le billet' }).nextElementSibling!;
		expect(spaces(under.textContent!)).toBe('Envoyé le 29 déc. 2026 à 13 h 05 par Camille Roussel');
	});

	it('cannot be pressed with nowhere to send it, and says why', () => {
		show({ guestEmail: null }, { ways: { email: null, sms: null } });
		expect(screen.getByRole('button', { name: 'Renvoyer le billet' })).toBeDisabled();
		expect(screen.getByText('Ni email ni mobile où envoyer le billet.')).toBeVisible();
	});

	it('is not there once the meal is over', () => {
		show({}, { resendable: false });
		expect(screen.queryByRole('button', { name: /Renvoyer le billet/ })).toBeNull();
	});
});

describe('the page of a client', () => {
	const guest = {
		name: 'Greta Olsen', email: 'greta@example.com', phone: '06 12 34 56 78' as string | null, tags: [], notes: null, newsletter: null,
		reservations: [], visits: 0, guestsArrived: 0, noShows: 0, amounts: [], lastVisit: null, lastVisitTimeZone: 'Europe/Paris', upcoming: 0,
	};

	it('writes and calls in one tap', () => {
		render(WithToasts, { component: Client, data: { guest, tagSuggestions: [] }, form: null });
		expect(link('greta@example.com')).toHaveAttribute('href', 'mailto:greta@example.com');
		expect(link('06 12 34 56 78')).toHaveAttribute('href', 'tel:+33612345678');
	});

	it('has no call to make without a phone', () => {
		render(WithToasts, { component: Client, data: { guest: { ...guest, phone: null }, tagSuggestions: [] }, form: null });
		expect(document.querySelector('a[href^="tel:"]')).toBeNull();
	});
});

describe('the Journal', () => {
	it('says what kind of information was corrected, and that a Ticket was sent again', () => {
		const line = { entityType: 'reservation', entityId: client.id, createdAt: '2026-12-29T12:05:00Z', admin: { id: 'a', email: 'camille@example.com' } };
		render(Journal, { data: { entries: [
			{ ...line, id: '1', action: 'reservation.details_corrected', metadata: { changed: ['name', 'allergy'] } },
			{ ...line, id: '2', action: 'reservation.ticket_sent', metadata: { ways: ['email'] } },
		] } as never });
		// Twice each: the table and the cards of a phone.
		expect(screen.getAllByText('Informations du client modifiées')).toHaveLength(2);
		expect(screen.getAllByText('nom, allergies')).toHaveLength(2);
		expect(screen.getAllByText('Billet renvoyé')).toHaveLength(2);
	});
});

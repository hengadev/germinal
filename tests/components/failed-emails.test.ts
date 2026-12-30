/** « Emails non partis » in À traiter: what each row offers, and what an Admin reads after a click. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ActionResult } from '$app/forms';
import Dashboard from '../../src/routes/(admin)/admin/+page.svelte';
import ToHandle from '../../src/routes/(admin)/admin/a-traiter/+page.svelte';
import { accept, answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';
import { alertsShown } from './alerts.ts';
import { toastsShown } from './toasts.ts';

const EMAIL = {
	id: '6f1f3a5e-0000-4000-8000-000000000001',
	version: 3,
	kind: 'ticket_confirmation',
	name: 'Billet',
	to: 'alice@exemple.fr',
	about: 'Table d’hiver · 22 janv. 2027 · Alice Fontaine',
	failedAt: '2026-12-29T13:05:00.000Z',
	why: 'L’adresse n’est pas valide.',
	mayHaveLeft: false,
	blocked: null as string | null,
	correction: 'reservation' as string | null,
	opensTicket: true,
	open: { href: '/admin/reservations/r1', label: 'Ouvrir la réservation' },
};
const SILENCE = { type: 'error', error: { status: 500, message: 'Internal Error' } } as ActionResult;
const refusal = (data: object) => answerWith({ type: 'failure', status: 409, location: '/', data });

const draw = (...emails: Partial<typeof EMAIL>[]) =>
	render(WithToasts, { component: ToHandle as never, data: { alerts: [], emails: emails.map((email) => ({ ...EMAIL, ...email })) } });
/** The line of the first email that did not leave. */
const row = () => within(within(screen.getByRole('list', { name: 'Emails non partis' })).getAllByRole('listitem')[0]);
const names = () => row().queryAllByRole('button').map((button) => button.textContent?.trim());
const press = (name: RegExp) => fireEvent.click(row().getByRole('button', { name }));
const inWindow = () => within(screen.getByRole('dialog'));
const sent = () => received.map((form) => Object.fromEntries(form));
const SHOWN = { id: EMAIL.id, version: '3', shown: 'alice@exemple.fr' };

beforeEach(() => {
	received.length = 0;
	update.mockClear();
	refreshAll.mockClear();
	accept('Billet : email envoyé à alice@exemple.fr');
});

describe('the page', () => {
	it('says that it is about money and emails, and that there is nothing to do', () => {
		draw();
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('À traiter : argent et emails');
		expect(screen.getByText(/argent attend une décision, et les emails qui ne sont pas partis/)).toBeInTheDocument();
		expect(screen.getByText('Rien à traiter.')).toBeInTheDocument();
	});

	it('says to whom, about what, when and why, on its line', () => {
		draw({});
		expect(screen.queryByText('Rien à traiter.')).toBeNull();
		for (const place of [row()]) {
			for (const said of ['alice@exemple.fr', EMAIL.about, /^(Dernier essai le )?29 déc\. 2026 à 14 h 05$/, EMAIL.why]) {
				expect(place.getByText(said, { normalizer: (text) => text.replace(/\s+/g, ' ').trim() })).toBeInTheDocument();
			}
			expect(place.getByRole('link', { name: 'Ouvrir la réservation' })).toHaveAttribute('href', '/admin/reservations/r1');
		}
	});

	it('does not offer what would be wrong, and says why', () => {
		draw({ blocked: 'Renvoyez l’invitation depuis Équipe', correction: null, open: { href: '/admin/team?onglet=staff', label: 'Ouvrir Équipe' } });
		expect(names()).toEqual(['C’est réglé']);
		expect(row().getByText('Renvoyez l’invitation depuis Équipe')).toBeInTheDocument();
		expect(row().getByRole('link', { name: 'Ouvrir Équipe' })).toBeInTheDocument();
	});
});

describe('« Renvoyer »', () => {
	it('sends to the address of the row at once, and says so', async () => {
		draw({});
		expect(names()).toEqual(['Renvoyer', 'Corriger l’adresse et renvoyer', 'C’est réglé']);
		await press(/^Renvoyer : Billet à alice/);
		await waitFor(() => expect(toastsShown()).toEqual(['Billet : email envoyé à alice@exemple.fr']));
		expect(sent()).toEqual([SHOWN]);
	});

	it('asks first when the email may have arrived', async () => {
		draw({ mayHaveLeft: true });
		await press(/^Renvoyer/);
		expect(received).toEqual([]);
		expect(inWindow().getByText(/est peut-être déjà arrivé à alice@exemple.fr : il arriverait alors deux fois/)).toBeInTheDocument();
		await fireEvent.click(inWindow().getByRole('button', { name: 'Renvoyer' }));
		await waitFor(() => expect(sent()).toEqual([SHOWN]));
	});

	it('says why it did not leave, and reads the list again', async () => {
		refusal({ error: 'L’email n’est pas parti à alice@exemple.fr. L’adresse n’est pas valide.' });
		draw({});
		await press(/^Renvoyer/);
		await waitFor(() => expect(toastsShown()).toEqual(['L’email n’est pas parti à alice@exemple.fr. L’adresse n’est pas valide.']));
		expect(refreshAll).toHaveBeenCalled();
	});

	it('without an answer, says to look before trying again', async () => {
		answerWith(SILENCE);
		draw({});
		await press(/^Renvoyer/);
		await waitFor(() => expect(toastsShown()).toEqual(['Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.']));
	});
});

describe('« Corriger l’adresse et renvoyer »', () => {
	const field = () => inWindow().getByLabelText<HTMLInputElement>('Adresse email');
	const type = (value: string) => fireEvent.input(field(), { target: { value } });
	const send = () => fireEvent.click(inWindow().getByRole('button', { name: 'Renvoyer' }));

	it('asks for the address, and whether to correct the Reservation, which it does not do by itself', async () => {
		draw({});
		await press(/^Corriger/);
		expect(field().value).toBe('alice@exemple.fr');
		expect(field()).toHaveAccessibleDescription('Cet email ouvre le billet : seule la bonne personne doit le recevoir.');
		const box = inWindow().getByRole('checkbox', { name: 'Corriger aussi la réservation' });
		expect(box).not.toBeChecked();
		await type('alice.f@exemple.fr');
		await fireEvent.click(box);
		await send();
		await waitFor(() => expect(sent()).toEqual([{ ...SHOWN, address: 'alice.f@exemple.fr', onReservation: 'yes' }]));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});

	it('says a refused address under the field, and keeps what was typed', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Cette adresse n’est pas valide.', field: 'address' } });
		draw({});
		await press(/^Corriger/);
		await type('alice@');
		await send();
		await waitFor(() => expect(field()).toHaveAccessibleDescription('Cette adresse n’est pas valide.'));
		expect(field().value).toBe('alice@');
		expect(toastsShown()).toEqual([]);
	});

	it('keeps the window and the text when no answer came', async () => {
		answerWith(SILENCE);
		draw({});
		await press(/^Corriger/);
		await type('alice.f@exemple.fr');
		await send();
		await waitFor(() => expect(alertsShown().join()).toContain('Rechargez la page pour voir si c’est fait.'));
		expect(field().value).toBe('alice.f@exemple.fr');
	});

	it('gives back what was typed after a window closed by accident, and closes when the row has changed', async () => {
		refusal({ error: 'Il est peut-être parti.', unknown: true });
		draw({});
		await press(/^Corriger/);
		await type('alice.f@exemple.fr');
		await fireEvent.click(inWindow().getByRole('button', { name: 'Annuler' }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await press(/^Corriger/);
		expect(field().value).toBe('alice.f@exemple.fr');
		await send();
		await waitFor(() => expect(toastsShown()).toEqual(['Il est peut-être parti.']));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(refreshAll).toHaveBeenCalled();
	});
});

it('« C’est réglé » asks before the row leaves the list', async () => {
	draw({});
	await press(/^C’est réglé/);
	expect(received).toEqual([]);
	expect(inWindow().getByText(/quitte cette liste sans être renvoyé/)).toBeInTheDocument();
	await fireEvent.click(inWindow().getByRole('button', { name: 'C’est réglé' }));
	await waitFor(() => expect(sent()).toEqual([SHOWN]));
});

describe('the first page of the admin', () => {
	const said = (moneyAlerts: object) => {
		render(Dashboard, {
			data: {
				moneyAlerts,
				recentBookings: [],
				upcomingSessions: [],
				stats: { pendingReservationsCount: 0, bookedThisWeek: [], paidOnlineThisWeek: [], ticketsThisWeek: 0, upcomingSessionsCount: 0 },
			} as never,
		});
		return screen.getByRole('link', { name: 'À traiter' }).parentElement!.querySelector('p')!.textContent!.replace(/\s+/g, ' ').trim();
	};
	it('says it short on a phone: how many, then what they are', () => {
		said({ total: 3, byKind: { refund_failed: 1 }, emails: 2 });
		const short = screen.getByRole('link', { name: 'À traiter' }).parentElement!.querySelectorAll('p')[1];
		expect(short.textContent!.replace(/\s+/g, ' ').trim()).toBe('3 à traiter 1 réservation, 2 emails');
		expect(short).toHaveClass('lg:hidden');
	});
	it('counts the emails apart from the Reservations', () => {
		expect(said({ total: 3, byKind: { refund_failed: 1 }, emails: 2 })).toBe('1 réservation à traiter — dont 1 remboursement refusé ; 2 emails non partis');
	});
	it('says the emails alone', () => {
		expect(said({ total: 1, byKind: {}, emails: 1 })).toBe('1 email non parti');
	});
});

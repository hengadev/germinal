/**
 * What each family of forms of the admin does with an answer, a refusal and a silence. The way
 * of sending itself is in `sending.test.ts`.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { choose, menuName } from './row-menu.ts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'svelte';
import type { ActionResult } from '$app/forms';
import PartySizeChange from '../../src/lib/components/admin/PartySizeChange.svelte';
import TalentCategoriesTab from '../../src/lib/components/admin/TalentCategoriesTab.svelte';
import GiftCardPage from '../../src/routes/(admin)/admin/cartes-cadeaux/[id]/+page.svelte';
import ClientPage from '../../src/routes/(admin)/admin/clients/[key]/+page.svelte';
import EmailsPage from '../../src/routes/(admin)/admin/emails/+page.svelte';
import NewInvitation from '../../src/routes/(admin)/admin/reservations/new/+page.svelte';
import SettingsPage from '../../src/routes/(admin)/admin/settings/+page.svelte';
import NewTalent from '../../src/routes/(admin)/admin/talents/new/+page.svelte';
import TalentsTab from '../../src/routes/(admin)/admin/talents/TalentsTab.svelte';
import WaitlistPage from '../../src/routes/(admin)/admin/waitlist/+page.svelte';
import { alertsShown } from './alerts.ts';
import { accept, answerWith, received, refuse, update } from './app-forms.ts';
import { goto, refreshAll } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const SILENCE = { type: 'error', error: { status: 500, message: 'Internal Error' } } as ActionResult;
const ENDED = { type: 'error', status: 401, error: { status: 401, message: 'Authentication required' } } as ActionResult;
const SESSION = /^Votre session est terminée\. Connectez-vous dans un nouvel onglet, puis réessayez\. Se connecter ↗$/;

/** The answer that is waited for. */
let reply: (answer: ActionResult) => void;
const wait = () => answerWith(new Promise((resolve) => (reply = resolve)));

const draw = (component: Component<any>, props: Record<string, unknown>) => render(WithToasts, { component, ...props });
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
/** Whatever the browser would ask to fill first: that is not what is looked at here. */
function press(name: string) {
	const pressed = button(name);
	if (pressed.form) pressed.form.noValidate = true;
	return fireEvent.click(pressed);
}
const type = (label: string | RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
	received.length = 0;
	for (const asked of [update, goto, refreshAll]) asked.mockClear();
	accept('Fait');
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('a talent', () => {
	const open = () => draw(NewTalent, { data: { categories: [], englishAuto: true }, form: null });

	it('« Ajouter le Talent » pressed twice creates one, and opens the list', async () => {
		wait();
		open();
		await type(/^Prénom/, 'Anna');
		await press('Ajouter le Talent');
		await press('Création…');
		await fireEvent.submit(button('Création…').form!);
		expect(received.map((form) => form.get('firstName'))).toEqual(['Anna']);

		reply({ type: 'success', status: 200, location: '/', data: { success: 'Talent ajouté' } });
		await waitFor(() => expect(goto).toHaveBeenCalledWith('/admin/talents', { replace: true }));
		expect(toastsShown()).toEqual(['Talent ajouté']);
		expect(update).not.toHaveBeenCalled();
	});

	it('without an answer, keeps the text and says where to look first', async () => {
		answerWith(SILENCE);
		open();
		await type(/^Prénom/, 'Anna');
		await press('Ajouter le Talent');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Pas de réponse du serveur. Regardez dans « Talents » si le talent est créé avant de réessayer.'));
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('Anna');
		expect(toastsShown()).toEqual([]);
		expect(button('Ajouter le Talent')).toBeEnabled();
	});

	it('says in the window why it was not deleted, and closes it once it is', async () => {
		draw(TalentsTab, { talents: [{ id: 't1', firstName: 'Anna', lastName: 'Blum', roleEn: '', bioEn: '', published: true }] });
		await choose(screen.getByRole('button', { name: menuName('Anna Blum') }), 'Supprimer');
		const dialog = within(screen.getByRole('dialog', { name: 'Supprimer le Talent' }));
		answerWith(ENDED);
		await fireEvent.click(dialog.getByRole('button', { name: 'Supprimer le talent' }));
		await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(SESSION));
		expect(update).not.toHaveBeenCalled();

		accept('Talent supprimé');
		await fireEvent.click(dialog.getByRole('button', { name: 'Supprimer le talent' }));
		await waitFor(() => expect(toastsShown()).toEqual(['Talent supprimé']));
		expect(update).toHaveBeenCalledWith({ reset: undefined, navigate: false });
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});
});

describe('a category', () => {
	it('says a refusal in the window, with the text still there', async () => {
		refuse('Ce slug existe déjà.');
		draw(TalentCategoriesTab, { categories: [], createDialogOpen: true });
		await type('Nom', 'Danse');
		await press('Créer la catégorie');
		await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Ce slug existe déjà.'));
		expect(screen.getByLabelText('Nom')).toHaveValue('Danse');
		expect(update).not.toHaveBeenCalled();
	});
});

describe('a client', () => {
	const open = () => render(ClientPage, {
		data: {
			guest: {
				name: 'Greta Olsen', email: 'greta@example.com', tags: [], notes: null, reservations: [], visits: 0, guestsArrived: 0, noShows: 0,
				amounts: [], newsletter: { subscribed: false, since: null }, upcoming: 0, lastVisit: null,
			},
			tagSuggestions: [],
		} as never,
		form: null,
	});

	it('keeps the note when the session has ended, and saves it with the same button', async () => {
		answerWith(ENDED);
		open();
		await type('Note privée', 'Allergique aux noix');
		await press('Enregistrer');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(SESSION));
		expect(screen.getByLabelText('Note privée')).toHaveValue('Allergique aux noix');
		expect(update).not.toHaveBeenCalled();

		answerWith({ type: 'success', status: 200, location: '/', data: { success: true } });
		await press('Enregistrer');
		expect(await screen.findByText('Enregistré')).toBeVisible();
		expect(received.map((form) => form.get('note'))).toEqual(['Allergique aux noix', 'Allergique aux noix']);
	});

	it('says in the window why the data was not erased', async () => {
		answerWith({ type: 'failure', status: 409, location: '/', data: { eraseError: 'Une réservation est à venir.' } });
		open();
		await press('Supprimer les données du client');
		await press('Supprimer définitivement');
		await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Une réservation est à venir.'));
	});
});

describe('a gift card', () => {
	const card = {
		id: 'c1', code: 'GERM2222AAAA', status: 'active', origin: 'admin', initialAmount: 10000, balance: 10000,
		createdAt: '2027-01-02T10:00:00Z', expiresAt: '2099-06-01T10:00:00Z',
	};
	const page = (form: unknown = null) => ({ data: { card, ledger: [] } as never, form: form as never });

	it('« Prolonger » without an answer keeps the date chosen, then works', async () => {
		answerWith(SILENCE);
		const { rerender } = draw(GiftCardPage, page());
		await type('Nouvelle date d’expiration', '2101-01-01');
		await press('Prolonger');
		await waitFor(() => expect(screen.getByText('Pas de réponse du serveur. Réessayez.')).toHaveAttribute('role', 'alert'));
		expect(screen.getByLabelText('Nouvelle date d’expiration')).toHaveValue('2101-01-01');
		expect(update).not.toHaveBeenCalled();

		answerWith({ type: 'success', status: 200, location: '/', data: { extendSuccess: true, message: 'Carte prolongée jusqu’au 1er juin 2028.' } });
		update.mockImplementationOnce(() => rerender({ component: GiftCardPage, ...page({ extendSuccess: true, message: 'Carte prolongée jusqu’au 1er juin 2028.' }) }));
		await press('Prolonger');
		expect(await screen.findByText('Carte prolongée jusqu’au 1er juin 2028.')).toBeVisible();
		expect(update).toHaveBeenCalledWith({ reset: false, navigate: false });
		expect(received.map((form) => form.get('expiresAt'))).toEqual(['2101-01-01', '2101-01-01']);
	});

	it('says in the window why it was not cancelled', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Carte déjà utilisée.' } });
		draw(GiftCardPage, page());
		await press('Annuler la carte');
		await screen.findByRole('dialog');
		await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Annuler la carte' }));
		await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Carte déjà utilisée.'));
	});
});

describe('a new invitation', () => {
	const session = { id: 's1', label: 'Dîner — 12 mars', availableCapacity: 8, priceAmount: null, currency: 'EUR' };
	const open = () => draw(NewInvitation, { data: { sessions: [session], textMessages: false } });
	const invited = { success: true, message: 'Son billet part par email.', reservationId: 'r1' };

	it('pressed twice invites once, and opens the reservation', async () => {
		wait();
		open();
		await type(/^Prénom/, 'Greta');
		await press('Créer l\'invitation');
		await press('Création…');
		expect(received).toHaveLength(1);

		reply({ type: 'success', status: 200, location: '/', data: invited });
		await waitFor(() => expect(goto).toHaveBeenCalledWith('/admin/reservations/r1', { replace: true }));
		expect(toastsShown()).toEqual(['Son billet part par email.']);
		expect(update).not.toHaveBeenCalled();
	});

	it.each<[string, ActionResult, string]>([
		['without an answer', SILENCE, 'Pas de réponse du serveur.'],
		['after an error', { type: 'error', status: 500, error: { status: 500, message: 'Internal Error' } } as ActionResult, 'L’opération n’a pas abouti.'],
	])('%s, keeps what was typed and says where to look first', async (_, answer, what) => {
		answerWith(answer);
		open();
		await type(/^Prénom/, 'Greta');
		await press('Créer l\'invitation');
		await waitFor(() => expect(screen.getByText(`${what} Regardez dans « Réservations » si l’invitation est partie avant de réessayer.`)).toHaveAttribute('role', 'alert'));
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('Greta');
		expect(button('Créer l\'invitation')).toBeEnabled();
	});

	it('says a refusal under the button', async () => {
		refuse('Indiquez un email ou un mobile.');
		open();
		await press('Créer l\'invitation');
		await waitFor(() => expect(screen.getByText('Indiquez un email ou un mobile.')).toHaveAttribute('role', 'alert'));
		expect(toastsShown()).toEqual([]);
	});
});

describe('the number of guests of a reservation', () => {
	it('keeps the panel and the number when the session has ended', async () => {
		answerWith(ENDED);
		const onsuccess = vi.fn();
		render(PartySizeChange, {
			reservation: {
				quantity: 2, totalAmount: 20000, balanceAmount: 20000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, currency: 'EUR',
				status: 'confirmed', isComp: false,
			},
			party: {
				depositPaid: 0, checkedIn: 0, availableCapacity: 8, totalCapacity: 10,
				refundPolicy: { type: 'manual' } as never, seatingStart: '2099-01-01T19:00:00Z',
			},
			onsuccess,
		});
		await press('Modifier le nombre');
		await press('+');
		await press('Confirmer');
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(SESSION));
		expect(screen.getByRole('spinbutton')).toHaveValue(3);
		expect([update.mock.calls, onsuccess.mock.calls]).toEqual([[], []]);

		answerWith({ type: 'success', status: 200, location: '/', data: { message: 'Fait' } });
		await press('Confirmer');
		await waitFor(() => expect(onsuccess).toHaveBeenCalledWith({ message: 'Fait' }));
		expect(button('Modifier le nombre')).toBeVisible();
	});
});

describe('a row of Emails', () => {
	const email = (id: string, status: string) => ({ id, type: 'ticket_confirmation', recipient: `${id}@example.com`, subject: id, status, attempts: 3, maxAttempts: 3, createdAt: '2026-10-01T10:00:00Z' });
	const open = () => draw(EmailsPage, { data: { emails: [email('a', 'failed'), email('b', 'failed')], filters: { status: 'failed', type: '' } } });

	it('sends again once, says where to look when nothing answers, and leaves the list as it is', async () => {
		wait();
		open();
		const [retry, other] = screen.getAllByTitle<HTMLButtonElement>('Retry');
		await fireEvent.click(retry);
		await fireEvent.click(retry);
		expect(received.map((form) => form.get('emailId'))).toEqual(['a']);
		expect(retry).toBeDisabled();
		expect(retry).toHaveAccessibleName('Envoi…');
		expect(other).toBeEnabled();

		reply(SILENCE);
		await waitFor(() => expect(toastsShown()).toEqual(['Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.']));
		expect(update).not.toHaveBeenCalled();
		expect(retry).toBeEnabled();
	});

	it('reads the list again under the same address once an email is deleted', async () => {
		answerWith({ type: 'success', status: 200, location: '/admin/emails', data: { success: true, message: 'Email deleted' } });
		open();
		await fireEvent.click(screen.getAllByTitle('Delete')[1]);
		await press('Supprimer l’email');
		await waitFor(() => expect(toastsShown()).toEqual(['Email deleted']));
		expect(received.map((form) => form.get('emailId'))).toEqual(['b']);
		expect(update).toHaveBeenCalledWith({ reset: undefined, navigate: false });
	});
});

describe('the waiting list', () => {
	const person = (name: string, more = {}) => ({
		id: name, name, email: `${name}@example.com`, phone: null, quantity: 1, rank: 1, state: 'waits', says: 'En attente', asked: 'Demande du 27 déc. à 9 h 12', hasRoom: false, ...more,
	});
	const line = (more = {}) => ({
		id: 's1', event: 'Table d’hiver', day: 'ven. 22 janv.', meal: 'Dîner de 19 h 00', seats: '12 places, aucune libre', free: 0, waiting: 3,
		off: 'Aucune place libre.', closed: false, next: [], people: [person('Alice Fontaine')], ...more,
	});
	const open = (...lines: object[]) => draw(WaitlistPage, { data: { lines, seatings: [], filters: { session: '', notified: '' } } });
	const next = () => button('Prévenir les prochains');

	it('names a Seating with its places and its line, and says why nobody can be told', async () => {
		open(line());
		expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
			/^Table d’hiver · ven\. 22 janv\. · Dîner de 19 h 00 · 12 places, aucune libre · 3 en attente$/
		);
		expect(next()).toHaveAttribute('aria-disabled', 'true');
		expect(next()).toHaveAccessibleDescription('Aucune place libre.');
		await fireEvent.click(next());
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('says to whom the message goes and for how many places, then sends those it named', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { success: true, message: '1 personne prévenue', missed: 'Le message n’est pas parti pour Marc Petit.' } });
		open(line({
			free: 3, off: null, seats: '12 places, 3 libres',
			next: [{ id: 'a', name: 'Alice Fontaine', quantity: 2 }, { id: 'm', name: 'Marc Petit', quantity: 1 }],
		}));
		await fireEvent.click(next());
		const dialog = within(screen.getByRole('dialog', { name: 'Prévenir les prochains ?' }));
		expect(dialog.getByText('Le message part à Alice Fontaine (2 places) et Marc Petit (1 place), pour 3 places libres.')).toBeInTheDocument();
		expect(received).toHaveLength(0);

		await fireEvent.click(dialog.getByRole('button', { name: 'Prévenir 2 personnes' }));
		await waitFor(() => expect(toastsShown()).toEqual(expect.arrayContaining(['1 personne prévenue', 'Le message n’est pas parti pour Marc Petit.'])));
		expect(received[0].get('session')).toBe('s1');
		expect(received[0].getAll('entryIds')).toEqual(['a', 'm']);
	});

	it('asks before writing to someone there is no room for', async () => {
		open(line());
		await press('Prévenir Alice Fontaine');
		expect(received).toHaveLength(0);
		const dialog = within(screen.getByRole('dialog', { name: 'Aucune place libre. Écrire quand même à Alice Fontaine ?' }));
		await fireEvent.click(dialog.getByRole('button', { name: 'Écrire à Alice Fontaine' }));
		await waitFor(() => expect(received).toHaveLength(1));
		expect([received[0].get('entryId'), received[0].get('evenFull')]).toEqual(['Alice Fontaine', 'yes']);
	});

	it('writes without a question to someone there is room for, and reads the list again when refused', async () => {
		refuse('Cette personne n’attend plus : elle a été prévenue ou retirée entre-temps.');
		open(line({ free: 1, off: null, people: [person('Alice Fontaine', { hasRoom: true })] }));
		await press('Prévenir Alice Fontaine');
		await waitFor(() => expect(toastsShown()).toEqual(['Cette personne n’attend plus : elle a été prévenue ou retirée entre-temps.']));
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(received[0].get('evenFull')).toBeNull();
		expect(refreshAll).toHaveBeenCalledOnce();
	});

	it('offers to write neither to who was told, nor to anyone of a Seating that is closed', () => {
		open(
			line({ people: [person('Alice Fontaine', { state: 'told', rank: null, says: 'Prévenue le 29 déc. à 14 h 05' })] }),
			line({ id: 's2', closed: true, off: 'Les réservations sont fermées : personne ne peut être prévenu.', people: [person('Marc Petit')] })
		);
		expect(screen.getByText(/Prévenue le 29 déc\. à 14 h 05/)).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Prévenir Alice Fontaine' })).toBeNull();
		expect(screen.queryByRole('button', { name: 'Prévenir Marc Petit' })).toBeNull();
	});
});

describe('the settings', () => {
	const open = () => draw(SettingsPage, { data: { settings: { senderEmail: 'a@example.com', giftCardsEnabled: false, maintenanceMode: false }, maintenanceForcedByEnv: false, defaultSender: 'noreply@example.com', contactEmail: 'contact@example.com' } });

	it('puts a switch back when nothing was saved', async () => {
		wait();
		open();
		const sales = screen.getByRole('checkbox', { name: 'Vendre des cartes cadeaux' });
		await fireEvent.click(sales);
		expect(sales).toBeDisabled();
		reply(SILENCE);
		await waitFor(() => expect(toastsShown()).toEqual(['Pas de réponse du serveur. Réessayez.']));
		expect(sales).toBeEnabled();
		expect(sales).not.toBeChecked();
	});

	it('keeps the address typed, and says under the button why it is not saved', async () => {
		answerWith({ type: 'error', status: 500, error: { status: 500, message: 'Internal Server Error' } } as ActionResult);
		open();
		await type('Adresse expéditeur', 'b@example.com');
		await press('Enregistrer');
		await waitFor(() => expect(alertsShown()).toEqual(['L’opération n’a pas abouti. Rechargez la page pour voir si c’est fait.']));
		expect(screen.getByLabelText('Adresse expéditeur')).toHaveValue('b@example.com');
	});

	const SWITCH = 'Activer le mode maintenance';
	const toggle = (name = SWITCH) => screen.getByRole<HTMLInputElement>('checkbox', { name });
	const draws = (settings: object, more: object = {}) =>
		draw(SettingsPage, { data: { settings, maintenanceForcedByEnv: false, defaultSender: 'noreply@example.com', contactEmail: 'contact@example.com', ...more } });
	const closing = () => within(screen.getByRole('dialog', { name: 'Fermer le site au public ?' }));

	it('asks once before closing the site, and « Annuler » sends nothing', async () => {
		draws({ maintenanceMode: false });
		await fireEvent.click(toggle());
		expect(toggle()).not.toBeChecked();
		expect(closing().getByText('Plus aucune réservation ne sera possible. Les billets déjà envoyés s’ouvrent toujours.')).toBeVisible();
		await fireEvent.click(closing().getByRole('button', { name: 'Annuler' }));
		expect(received).toHaveLength(0);
		expect(toggle()).not.toBeChecked();
	});

	it('closes the site once confirmed, however many times the button is pressed', async () => {
		wait();
		draws({ maintenanceMode: false });
		await fireEvent.click(toggle());
		await fireEvent.click(closing().getByRole('button', { name: 'Fermer le site' }));
		await fireEvent.click(closing().getByRole('button', { name: /Fermeture|Fermer le site/ }));
		expect(received).toHaveLength(1);
		expect(received[0].get('maintenanceMode')).toBe('true');
		reply({ type: 'success', status: 200, location: '/', data: { success: true } });
		await waitFor(() => expect(toastsShown()).toEqual(['Mode maintenance activé']));
	});

	it.each([
		['a refusal', { type: 'failure', status: 500, location: '/', data: { error: 'L’enregistrement n’a pas abouti.' } } as ActionResult],
		['no network', SILENCE],
		['a session that has ended', ENDED],
	])('says beside the switch that the site is still open after %s', async (_, answer) => {
		answerWith(answer);
		draws({ maintenanceMode: false });
		await fireEvent.click(toggle());
		await fireEvent.click(closing().getByRole('button', { name: 'Fermer le site' }));
		await waitFor(() => expect(screen.getByText('Non enregistré : le site est toujours ouvert.')).toBeInTheDocument());
		expect(toggle()).not.toBeChecked();
	});

	it.each([
		['a refusal', { type: 'failure', status: 500, location: '/', data: { error: 'L’enregistrement n’a pas abouti.' } } as ActionResult],
		['no network', SILENCE],
		['a session that has ended', ENDED],
	])('reopens without asking, and stays closed after %s', async (_, answer) => {
		wait();
		draws({ maintenanceMode: true });
		await fireEvent.click(toggle());
		expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
		expect(toggle()).toBeDisabled();
		await fireEvent.click(toggle());
		expect(received).toHaveLength(1);
		expect(received[0].get('maintenanceMode')).toBe('false');
		reply(answer);
		await waitFor(() => expect(screen.getByText('Non enregistré : le site est toujours fermé.')).toBeInTheDocument());
		await waitFor(() => expect(toggle()).toBeEnabled());
		expect(toggle()).toBeChecked();
	});

	it('says that the gift cards are still not on sale', async () => {
		answerWith(SILENCE);
		draws({ giftCardsEnabled: false });
		await fireEvent.click(toggle('Vendre des cartes cadeaux'));
		await waitFor(() => expect(screen.getByText('Non enregistré : la vente est toujours fermée.')).toBeInTheDocument());
		expect(received[0].get('giftCardsEnabled')).toBe('true');
		expect(toggle('Vendre des cartes cadeaux')).not.toBeChecked();
	});

	it('says why the site stays closed when the server’s settings keep it so', () => {
		draws({ maintenanceMode: false }, { maintenanceForcedByEnv: true });
		expect(toggle()).toBeChecked();
		expect(toggle()).toBeDisabled();
		expect(screen.getByText(/^Les réglages du serveur gardent le site fermé/)).toBeInTheDocument();
	});

	it('shows the address in use and where replies go, with the way back only from another one', () => {
		const { unmount } = draws({ senderEmail: null });
		expect(screen.getByText('Adresse utilisée : noreply@example.com (par défaut)')).toBeInTheDocument();
		expect(screen.getByText('Les réponses arrivent à contact@example.com')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: 'Revenir à l’adresse par défaut' })).not.toBeInTheDocument();
		unmount();
		draws({ senderEmail: 'hello@example.com' });
		expect(screen.getByText('Adresse utilisée : hello@example.com')).toBeInTheDocument();
		expect(button('Revenir à l’adresse par défaut')).toBeInTheDocument();
	});

	it('says under the field why an address is refused, and keeps it', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Utilisez une adresse en @example.com. Les autres seraient refusées.', field: 'senderEmail' } });
		draws({ senderEmail: null });
		await type('Adresse expéditeur', 'b@elsewhere.example');
		await press('Enregistrer');
		await waitFor(() => expect(screen.getByLabelText('Adresse expéditeur')).toHaveAccessibleDescription('Utilisez une adresse en @example.com. Les autres seraient refusées.'));
		expect(screen.getByLabelText('Adresse expéditeur')).toHaveValue('b@elsewhere.example');
	});

	it('says that a picture is deleted, in French', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { success: true } });
		draw(SettingsPage, { data: { settings: { heroImage: { id: 'm1', type: 'image', url: '/a.jpg', size: 1, mimeType: 'image/jpeg' } }, maintenanceForcedByEnv: false } });
		await press('Supprimer la photo');
		await fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Supprimer la photo' }));
		await waitFor(() => expect(toastsShown()).toEqual(['Photo d’accueil supprimée']));
	});
});

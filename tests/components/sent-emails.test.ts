/** « Emails envoyés »: what each row says and offers, and the window that shows an email. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EmailsPage from '../../src/routes/(admin)/admin/emails/+page.svelte';
import { EMAIL_KINDS } from '../../src/lib/utils/email-kinds.ts';
import { accept, received, refuse, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { choose, menuItem, menuItems, openMenu } from './row-menu.ts';
import { failedEmail, sentEmail, sentEmails } from './sent-email.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const BODY = '<!DOCTYPE html><html><body><script>top.hacked = 1</script><img src="https://spy.example/p.gif"><a href="https://germinal.example/tickets/secret">Billet</a></body></html>';

const draw = (...emails: object[]) => render(WithToasts, { component: EmailsPage as never, ...sentEmails(...emails) });
const row = () => within(within(screen.getByRole('table')).getAllByRole('row')[1]);
const seeButton = () => row().getByRole('button', { name: /^Voir l’email/ });
const more = () => row().getByRole('button', { name: /^Actions pour / });
const inWindow = () => within(screen.getByRole('dialog'));
const plain = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();
const answer = vi.fn();

beforeEach(() => {
	received.length = 0;
	update.mockClear();
	refreshAll.mockClear();
	accept('Billet : email envoyé à a@example.com');
	answer.mockReset().mockImplementation(async () => Response.json({ html: BODY, text: 'Votre billet' }));
	vi.stubGlobal('fetch', answer);
});
afterEach(() => vi.unstubAllGlobals());

describe('the list', () => {
	it('says the state, the tries and the dates in one column, in the table and on the card', () => {
		draw(failedEmail('a'));
		for (const place of [screen.getByRole('table'), screen.getByRole('article')]) {
			const text = plain(place);
			for (const said of ['Billet a', 'a@example.com', 'Non parti', 'Dernier essai le 1er oct. 2026 à 12 h 01 · 3 essais', 'L’adresse n’est pas valide.', 'Écrit le']) {
				expect(text).toContain(said);
			}
		}
		expect(within(screen.getByRole('table')).getAllByRole('columnheader').map(plain)).toEqual(['Email', 'Pour', 'Statut', 'Actions']);
	});

	it('names each state in French', () => {
		draw(
			sentEmail('a'), sentEmail('b', { state: 'pending' }), sentEmail('c', { state: 'sending' }), sentEmail('d', { state: 'settled' }),
			failedEmail('e'), failedEmail('f', { mayHaveLeft: true }, { mayHaveLeft: true })
		);
		const table = within(screen.getByRole('table'));
		for (const state of ['Envoyé', 'En attente', 'Envoi en cours', 'Réglé', 'Non parti', 'Peut-être parti']) expect(table.getByText(state)).toBeInTheDocument();
	});

	it('has every kind in the filter, under the name of the rows', () => {
		draw(sentEmail('a'));
		const options = [...(screen.getAllByLabelText('Type')[0] as HTMLSelectElement).options].map((option) => option.textContent);
		expect(options).toEqual(['Tous les types', ...Object.values(EMAIL_KINDS)]);
	});

	it('says when it does not show them all', () => {
		render(WithToasts, { component: EmailsPage as never, data: { ...sentEmails(sentEmail('a')).data, total: 340 } });
		expect(screen.getByText(/Les 1 derniers emails sur 340/)).toBeInTheDocument();
	});
});

describe('what can be done', () => {
	it('is written for one that left, with its Reservation', async () => {
		draw(sentEmail('a', { reservation: '/admin/reservations/r1' }));
		await openMenu(more());
		expect(menuItems().map(plain)).toEqual(['Ouvrir la réservation', 'Supprimer']);
		expect(menuItem('Ouvrir la réservation')).toHaveAttribute('href', '/admin/reservations/r1');
	});

	it('asks before it sends again, and says to whom', async () => {
		draw(failedEmail('a', { to: 'alice@exemple.fr' }));
		expect(plain(row().getAllByRole('cell')[1])).toBe('a@example.com Corrigée depuis : alice@exemple.fr');
		await choose(more(), 'Renvoyer');
		expect(plain(screen.getByRole('dialog'))).toContain('« Billet » part à alice@exemple.fr.');
		expect(received).toHaveLength(0);
		await fireEvent.click(inWindow().getByRole('button', { name: 'Renvoyer' }));
		await waitFor(() => expect(toastsShown()).toEqual(['Billet : email envoyé à a@example.com']));
		expect(received.map((form) => Object.fromEntries(form))).toEqual([{ id: 'a', version: '3', shown: 'alice@exemple.fr' }]);
	});

	it('reads the list again when the email did not leave', async () => {
		refuse('L’email n’est pas parti à a@example.com.');
		draw(failedEmail('a'));
		await choose(more(), 'Renvoyer');
		await fireEvent.click(inWindow().getByRole('button', { name: 'Renvoyer' }));
		await waitFor(() => expect(inWindow().getByRole('alert')).toHaveTextContent('L’email n’est pas parti à a@example.com.'));
		expect(refreshAll).toHaveBeenCalled();
	});

	it('corrects the address in the window of À traiter', async () => {
		draw(failedEmail('a'));
		await choose(more(), 'Corriger l’adresse et renvoyer');
		await fireEvent.input(inWindow().getByLabelText('Adresse email'), { target: { value: 'alice@exemple.fr' } });
		await fireEvent.click(inWindow().getByRole('checkbox', { name: 'Corriger aussi la réservation' }));
		await fireEvent.click(inWindow().getByRole('button', { name: 'Renvoyer' }));
		await waitFor(() => expect(received).toHaveLength(1));
		expect(Object.fromEntries(received[0])).toEqual({ id: 'a', version: '3', shown: 'a@example.com', address: 'alice@exemple.fr', onReservation: 'yes' });
	});

	it('says why one is not sent again', async () => {
		draw(failedEmail('a', { blocked: 'Renvoyez l’invitation depuis Équipe', correction: null }));
		expect(row().getByText('Renvoyez l’invitation depuis Équipe')).toBeInTheDocument();
		await openMenu(more());
		expect(menuItem('Renvoyer')).toHaveAttribute('aria-disabled', 'true');
		expect(menuItems()).toHaveLength(3);
	});

	it('offers nothing of one that is of no more use, and says so', async () => {
		draw(failedEmail('a', {}, { again: null }));
		expect(row().getByText('Ne sert plus')).toBeInTheDocument();
		await openMenu(more());
		expect(menuItems().map(plain)).toEqual(['Ouvrir la réservation', 'Supprimer']);
	});

	it('says that one that waits will not leave once it is deleted', async () => {
		draw(sentEmail('a', { state: 'pending', sentAt: null }));
		await fireEvent.click(row().getByRole('button', { name: /^Supprimer/ }));
		expect(plain(screen.getByRole('dialog'))).toContain('Il n’est pas encore parti : il ne partira pas.');
	});
});

describe('the window of an email', () => {
	const open = async () => {
		await fireEvent.click(seeButton());
		return (await screen.findByTitle('Email « Billet a »')) as HTMLIFrameElement;
	};

	it('asks for the whole email only when it opens', async () => {
		draw(sentEmail('a'));
		expect(answer).not.toHaveBeenCalled();
		const frame = await open();
		expect(answer.mock.calls).toEqual([['/api/admin/emails/a']]);
		expect(frame.getAttribute('srcdoc')).toContain('https://germinal.example/tickets/secret');
		expect(plain(screen.getByRole('dialog'))).toContain('Votre billet');
	});

	it('gives the frame no permission, and shuts it to what is outside', async () => {
		draw(sentEmail('a'));
		const frame = await open();
		expect(frame.getAttribute('sandbox')).toBe('');
		const page = new DOMParser().parseFromString(frame.getAttribute('srcdoc')!, 'text/html');
		const first = page.head.firstElementChild!;
		expect(first.getAttribute('http-equiv')).toBe('Content-Security-Policy');
		expect(first.getAttribute('content')).toBe("default-src 'none'; img-src data:; style-src 'unsafe-inline'");
		expect(page.querySelector('base')!.getAttribute('target')).toBe('_blank');
		expect(page.compatMode).toBe('CSS1Compat');
		expect((window as { hacked?: number }).hacked).toBeUndefined();
	});

	it('closes with Escape, even after a click in the email, and gives the keyboard back', async () => {
		draw(sentEmail('a'));
		const frame = await open();
		frame.focus();
		await fireEvent.blur(window);
		await waitFor(() => expect(screen.getByRole('dialog')).toHaveFocus());
		await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		expect(seeButton()).toHaveFocus();
	});

	it('shows the text of an email that has nothing else', async () => {
		answer.mockImplementation(async () => Response.json({ html: '', text: 'Merci de votre venue' }));
		draw(sentEmail('a'));
		await fireEvent.click(seeButton());
		await waitFor(() => expect(screen.getAllByText('Merci de votre venue')[0]).toBeVisible());
		expect(document.querySelector('iframe')).toBeNull();
	});

	it('says when it could not be read, and tries again', async () => {
		answer.mockResolvedValueOnce(new Response(null, { status: 500 }));
		draw(sentEmail('a'));
		await fireEvent.click(seeButton());
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('L’email n’a pas pu être chargé.'));
		await fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
		expect(await screen.findByTitle('Email « Billet a »')).toBeInTheDocument();
	});
});

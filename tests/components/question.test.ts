/**
 * The one question before an action: nothing leaves before its button, the window stays with
 * the reason when it is not done, and the keyboard goes back to the row.
 */
import { choose } from './row-menu.ts';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult } from '$app/forms';
import EmailsPage from '../../src/routes/(admin)/admin/emails/+page.svelte';
import StaffTab from '../../src/routes/(admin)/admin/team/StaffTab.svelte';
import { accept, answerWith, received, refuse, update } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const email = (id: string) => ({ id, type: 'ticket_confirmation', recipient: `${id}@example.com`, subject: `Billet ${id}`, status: 'sent', attempts: 1, maxAttempts: 3, createdAt: '2026-10-01T10:00:00Z' });
const emails = (...ids: string[]) => ({ data: { emails: ids.map(email), filters: { status: '', type: '' } } });
const open = (...ids: string[]) => render(WithToasts, { component: EmailsPage, ...emails(...ids) });

/** The buttons of the table: the cards of a phone are drawn too. */
const rows = () => within(screen.getByRole('table')).getAllByTitle('Delete');
const asked = () => within(screen.getByRole('dialog'));
const press = (name: string) => fireEvent.click(asked().getByRole('button', { name }));
const closed = () => expect(screen.queryByRole('dialog')).toBeNull();

beforeEach(() => {
	received.length = 0;
	update.mockReset();
	accept('Email supprimé');
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('a question', () => {
	it('names the email and the action, and sends nothing before its button', async () => {
		open('a', 'b');
		await fireEvent.click(rows()[1]);

		const window = screen.getByRole('dialog', { name: 'Supprimer cet email ?' });
		expect(window).toHaveTextContent('« Billet b », pour b@example.com.');
		expect(window).toHaveTextContent('Cette suppression est définitive.');
		expect(asked().getByRole('button', { name: 'Annuler' })).toBeVisible();
		expect(received).toEqual([]);
	});

	it('is left without doing anything by Escape, « Annuler » or a click beside', async () => {
		open('a');
		for (const leave of [
			() => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }),
			() => press('Annuler'),
			() => fireEvent.click(document.querySelector('.overlay.visible')!),
		]) {
			await fireEvent.click(rows()[0]);
			await leave();
			closed();
			expect(rows()[0]).toHaveFocus();
		}
		expect(received).toEqual([]);
	});

	it('does it once after two clicks, and stays while it is on its way', async () => {
		let reply!: (answer: ActionResult) => void;
		answerWith(new Promise((resolve) => (reply = resolve)));
		open('a');
		await fireEvent.click(rows()[0]);
		const button = asked().getByRole('button', { name: 'Supprimer l’email' });
		await fireEvent.click(button);
		await fireEvent.click(button);
		await fireEvent.submit(button.closest('form')!);
		expect(received.map((form) => form.get('emailId'))).toEqual(['a']);

		await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		await fireEvent.click(document.querySelector('.overlay.visible')!);
		expect(asked().getByRole('button', { name: 'Annuler' })).toBeDisabled();
		expect(screen.getByRole('dialog')).toBeVisible();

		reply({ type: 'success', status: 200, location: '/', data: { success: true, message: 'Email supprimé' } });
		await waitFor(closed);
	});

	it.each<[string, () => void, string]>([
		['a refusal', () => refuse('Cet email est en cours d’envoi.'), 'Cet email est en cours d’envoi.'],
		['no answer', () => answerWith({ type: 'error', error: { status: 500, message: 'Internal Error' } } as ActionResult), 'Pas de réponse du serveur. Réessayez.'],
	])('stays open with its reason after %s', async (_name, answer, reason) => {
		answer();
		open('a');
		await fireEvent.click(rows()[0]);
		await press('Supprimer l’email');
		await waitFor(() => expect(asked().getByRole('alert')).toHaveTextContent(reason));
		expect(asked().getByRole('button', { name: 'Supprimer l’email' })).toBeEnabled();
		expect(update).not.toHaveBeenCalled();
		expect(toastsShown()).toEqual([]);
	});

	it('sends the email that was shown, though the list was read again meanwhile', async () => {
		const page = open('a', 'b');
		await fireEvent.click(rows()[1]);
		await page.rerender({ component: EmailsPage, ...emails('new', 'a', 'b') });
		await press('Supprimer l’email');
		expect(received.map((form) => form.get('emailId'))).toEqual(['b']);
	});

	it('gives the keyboard to the row that took the place of the one that is gone', async () => {
		const page = open('a', 'b', 'c');
		update.mockImplementation(async () => {
			await page.rerender({ component: EmailsPage, ...emails('a', 'c') });
		});
		await fireEvent.click(rows()[1]);
		await press('Supprimer l’email');
		await waitFor(() => expect(rows()).toHaveLength(2));
		await waitFor(() => expect(rows()[1]).toHaveFocus());
		closed();
	});
});

describe('a question whose action is a request', () => {
	const staff = { id: 's1', email: 'ana@example.com', firstName: 'Ana', lastName: 'Blum', phone: null, role: 'staff', createdAt: '2026-10-01T10:00:00Z' };

	it('sends nothing before « Envoyer l’email », then once, and gives the keyboard back', async () => {
		let answer = Response.json({ error: 'Compte introuvable' }, { status: 404 });
		const fetched = vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? answer : Response.json([staff])));
		vi.stubGlobal('fetch', fetched);
		const posted = () => fetched.mock.calls.filter(([, init]) => init?.method === 'POST');
		render(WithToasts, { component: StaffTab, textMessages: false });
		const [key] = await screen.findAllByRole('button', { name: 'Actions pour Ana Blum' });

		await choose(key, 'Réinitialiser le mot de passe');
		expect(screen.getByRole('dialog')).toHaveTextContent('Un email partira à ana@example.com');
		expect(posted()).toEqual([]);

		await press('Envoyer l’email');
		await waitFor(() => expect(asked().getByRole('alert')).toHaveTextContent('Compte introuvable'));

		answer = Response.json({ success: 'Email envoyé à ana@example.com' });
		await press('Envoyer l’email');
		await fireEvent.click(asked().getByRole('button', { name: /Envoi/ }));
		await waitFor(() => expect(toastsShown()).toEqual(['Email envoyé à ana@example.com']));
		await tick();
		expect(posted()).toHaveLength(2);
		closed();
		expect(key).toHaveFocus();
	});
});

/**
 * The one way to send a form of the admin (`sending`): what is said when it fails, the button
 * while it works, and the page that stays.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult } from '$app/forms';
import RowAction from '../../src/lib/components/admin/RowAction.svelte';
import { again, type Says } from '../../src/lib/utils/sending.svelte.ts';
import { accept, answerWith, received, refuse, update } from './app-forms.ts';
import SendingForm from './SendingForm.svelte';
import WithToaster from './WithToaster.svelte';

const SILENCE = { type: 'error', error: { status: 500, message: 'Internal Error' } } as ActionResult;
const status = (code: number) => ({ type: 'error', status: code, error: { status: code, message: 'Internal Error' } }) as ActionResult;
const SESSION = 'Votre session est terminée. Connectez-vous dans un nouvel onglet, puis réessayez.';

const save = () => screen.getByRole('button', { name: 'Enregistrer' });
const field = () => screen.getByLabelText('Nom');
const said = () => screen.getByRole('alert');

beforeEach(() => {
	received.length = 0;
	update.mockReset();
	accept('Enregistré');
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('a form of the admin', () => {
	it('after a success, reads the page again where it is', async () => {
		const done = vi.fn(), after = vi.fn();
		render(SendingForm, { done, after, reset: false });
		await fireEvent.click(save());
		await waitFor(() => expect(after).toHaveBeenCalledWith({ success: 'Enregistré' }));
		expect(update.mock.calls).toEqual([[{ reset: false, navigate: false }]]);
		expect(done.mock.invocationCallOrder[0]).toBeLessThan(update.mock.invocationCallOrder[0]);
		expect(save()).toBeEnabled();
		expect(said()).toHaveTextContent('');
	});

	it('does not read a page that is being left', async () => {
		render(SendingForm, { done: () => false });
		await fireEvent.click(save());
		await waitFor(() => expect(save()).toBeEnabled());
		expect(update).not.toHaveBeenCalled();
	});

	it('says a refusal under the button, or under the field that it names', async () => {
		refuse('Ce nom existe déjà.');
		render(SendingForm);
		await fireEvent.click(save());
		await waitFor(() => expect(said()).toHaveTextContent('Ce nom existe déjà.'));

		answerWith({ type: 'failure', status: 400, location: '/', data: { error: 'Le nom est trop long.', field: 'name' } });
		await fireEvent.click(save());
		await waitFor(() => expect(screen.getByTestId('field')).toHaveTextContent('Le nom est trop long.'));
		expect(said()).toHaveTextContent('');
		expect(update).not.toHaveBeenCalled();
	});

	const TEXT = 'Votre texte est toujours là : réessayez.', RELOAD = 'Rechargez la page pour voir si c’est fait.';
	it.each<[string, Says, ActionResult, string]>([
		['silence, with text', 'text', SILENCE, `Pas de réponse du serveur. ${TEXT}`],
		['silence, a button alone', 'button', SILENCE, 'Pas de réponse du serveur. Réessayez.'],
		['silence, something created', 'once', SILENCE, `Pas de réponse du serveur. ${RELOAD}`],
		['silence, about money', again('Il ne partira pas deux fois.'), SILENCE, 'Pas de réseau. Il ne partira pas deux fois.'],
		['500, with text', 'text', status(500), `L’opération n’a pas abouti. ${TEXT}`],
		['500, a button alone', 'button', status(500), 'L’opération n’a pas abouti. Réessayez.'],
		['500, something created', 'once', status(500), `L’opération n’a pas abouti. ${RELOAD}`],
		['the page of a proxy', 'button', { type: 'error', error: { status: 502, message: 'Bad Gateway' } } as ActionResult, 'L’opération n’a pas abouti. Réessayez.'],
	])('%s: says what to do, and keeps the page and the text', async (_name, says, answer, sentence) => {
		answerWith(answer);
		render(SendingForm, { says });
		await fireEvent.input(field(), { target: { value: 'Marc' } });
		await fireEvent.click(save());
		await waitFor(() => expect(said()).toHaveTextContent(sentence));
		expect(screen.queryByRole('link')).toBeNull();
		expect(field()).toHaveValue('Marc');
		expect(update).not.toHaveBeenCalled();
		expect(save()).toBeEnabled();
	});

	it('a session that has ended: signs in elsewhere, then the same button works', async () => {
		answerWith(status(401));
		render(SendingForm);
		await fireEvent.input(field(), { target: { value: 'Marc' } });
		await fireEvent.click(save());
		await waitFor(() => expect(said()).toHaveTextContent(SESSION));
		const link = screen.getByRole('link', { name: 'Se connecter ↗' });
		expect(link).toHaveAttribute('href', '/login');
		expect(link).toHaveAttribute('target', '_blank');
		expect(update).not.toHaveBeenCalled();

		accept('Enregistré');
		await fireEvent.click(save());
		await waitFor(() => expect(update).toHaveBeenCalledOnce());
		expect(said()).toHaveTextContent('');
		expect(received.map((form) => form.get('name'))).toEqual(['Marc', 'Marc']);
	});

	it('sends once, whatever is pressed meanwhile, and says what it does', async () => {
		let reply!: (answer: ActionResult) => void;
		answerWith(new Promise((resolve) => (reply = resolve)));
		render(SendingForm);
		const form = field().closest('form')!;
		await fireEvent.submit(form);
		const button = screen.getByRole('button', { name: 'Enregistrement…' });
		expect(button).toBeDisabled();
		await fireEvent.click(button);
		await fireEvent.submit(form);
		await fireEvent.click(screen.getByRole('button', { name: 'Envoi…' }));
		expect(received).toHaveLength(1);

		reply(SILENCE);
		await waitFor(() => expect(save()).toBeEnabled());
	});

	it('is free again even if the page could not be read again', async () => {
		update.mockRejectedValueOnce(new Error('gone'));
		const late = vi.fn();
		process.once('unhandledRejection', late);
		render(SendingForm);
		await fireEvent.click(save());
		await waitFor(() => expect(update).toHaveBeenCalled());
		await waitFor(() => expect(save()).toBeEnabled());
		await vi.waitFor(() => expect(late).toHaveBeenCalled());
	});

	it('sends nothing when it is stopped first', async () => {
		render(SendingForm, { before: () => false });
		await fireEvent.click(save());
		expect(received).toEqual([]);
		expect(save()).toBeEnabled();
	});
});

describe('a request of its own', () => {
	const server = vi.fn<typeof fetch>();
	const post = () => fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
	beforeEach(() => {
		server.mockReset();
		vi.stubGlobal('fetch', server);
	});

	it('gives what the server answered', async () => {
		server.mockResolvedValue(Response.json({ id: 1 }));
		const onfetch = vi.fn();
		render(SendingForm, { onfetch });
		await post();
		await waitFor(() => expect(onfetch).toHaveBeenCalledWith({ id: 1 }));
	});

	it.each<[string, () => Promise<Response>, string]>([
		['a refusal', async () => Response.json({ error: 'Le prénom est requis' }, { status: 400 }), 'Le prénom est requis'],
		['no network', async () => Promise.reject(new TypeError('Failed to fetch')), 'Pas de réponse du serveur. Votre texte est toujours là : réessayez.'],
		['the page of a Wi-Fi', async () => new Response('<html>Wi-Fi gratuit</html>'), 'Pas de réponse du serveur. Votre texte est toujours là : réessayez.'],
		['500', async () => Response.json({ error: 'Failed to create' }, { status: 500 }), 'L’opération n’a pas abouti. Votre texte est toujours là : réessayez.'],
		['401', async () => Response.json({ message: 'Authentication required' }, { status: 401 }), SESSION],
	])('%s: says it, and is free again', async (_name, answer, sentence) => {
		server.mockImplementation(answer);
		const onfetch = vi.fn();
		render(SendingForm, { onfetch });
		await post();
		await waitFor(() => expect(said()).toHaveTextContent(sentence));
		expect(onfetch).not.toHaveBeenCalled();
		expect(screen.getByRole('button', { name: 'Envoyer' })).toBeEnabled();
	});
});

describe('an action without a field', () => {
	const draw = (props = {}) =>
		render(WithToaster, { component: RowAction, action: '?/retry', fields: { id: '7', ids: ['a', 'b'] }, doing: 'Envoi…', title: 'Renvoyer', children: createRawSnippet(() => ({ render: () => '<i></i>' })), ...props });
	const press = () => fireEvent.click(screen.getByTitle('Renvoyer'));
	beforeEach(() => {
		// jsdom has no animations, and the toasts slide in.
		Element.prototype.animate = () => ({ cancel() {} }) as never;
	});

	it('says in a toast what was done', async () => {
		draw();
		await press();
		expect(await screen.findByText('Enregistré')).toBeVisible();
		expect([received[0].get('id'), received[0].getAll('ids')]).toEqual(['7', ['a', 'b']]);
	});

	it('says in an error toast that the session has ended, with the way to sign in', async () => {
		answerWith(status(401));
		draw();
		await press();
		expect(await screen.findByText(SESSION)).toBeVisible();
		const link = screen.getByRole('link', { name: 'Se connecter ↗' });
		expect(link).toHaveAttribute('href', '/login');
		expect(link).toHaveAttribute('target', '_blank');
		expect(update).not.toHaveBeenCalled();
	});

	it('asks first, when there is a question', async () => {
		const confirm = vi.fn(() => false);
		vi.stubGlobal('confirm', confirm);
		draw({ ask: 'Supprimer ?' });
		await press();
		expect(received).toEqual([]);
		confirm.mockReturnValue(true);
		await press();
		await waitFor(() => expect(received).toHaveLength(1));
	});
});

/**
 * The login page: what it says when it refuses, and a button that waits no longer than the
 * server says, after a reload, beside another tab, or on a computer that has slept.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LoginPage from '../../src/routes/(auth)/login/+page.svelte';
import { answerWith } from './app-forms.ts';

const EXPIRED = 'Votre session a expiré. Reconnectez-vous pour continuer.';
const NOT_SAVED = 'Votre session avait expiré : votre dernière action n’a pas été enregistrée. Reconnectez-vous, puis recommencez.';
const WRONG = 'Email ou mot de passe incorrect.';
const minutes = (n: number) => `Trop de tentatives. Réessayez dans ${n} minute${n > 1 ? 's' : ''}.`;

const data = {
	isAdminDomain: false,
	showMockCredentials: false,
	mockCredentials: [],
	csrfToken: '',
	notSaved: false,
	sessionExpired: false,
	wait: 0,
};
/** What the server answers past the limit. */
const tooMany = (seconds: number) => ({ error: minutes(Math.ceil(seconds / 60)), retryAfterSeconds: seconds });

const button = () => screen.getByRole('button', { name: 'Se connecter' });
const said = () => screen.getByRole('alert').textContent!.trim();

/** The server's answer to « how long is left? ». */
let left = 0;
const server = vi.fn(async () => Response.json({ seconds: left }));
const pass = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

beforeEach(() => {
	vi.useFakeTimers();
	server.mockClear();
	server.mockImplementation(async () => Response.json({ seconds: left }));
	vi.stubGlobal('fetch', server);
	// For the offer to install the Admin app, at its address.
	vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('what the login page says', () => {
	it.each([
		[true, 'Admin'],
		[false, 'Staff'],
	])('begins with the logo and the app of its address: admin %s', (isAdminDomain, app) => {
		render(LoginPage, { data: { ...data, isAdminDomain }, form: null });
		const logo = screen.getByRole('img', { name: 'Germinal' });
		expect(logo.parentElement).toHaveTextContent(app);
		expect(logo.compareDocumentPosition(screen.getByRole('heading', { name: 'Se connecter' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});

	it('keeps a place for it from the start, read out when something comes', () => {
		render(LoginPage, { data, form: null });
		expect(said()).toBe('');
		expect(button()).toBeEnabled();
	});

	it.each([WRONG, 'Ce compte est désactivé. Adressez-vous à un administrateur.', 'Service temporairement indisponible. Veuillez réessayer dans un instant.'])(
		'shows the words of the server: %s',
		(error) => {
			render(LoginPage, { data, form: { error } });
			expect(said()).toBe(error);
			expect(button()).toBeEnabled();
		}
	);

	it('says that the session has expired, and nothing of the kind when it has not', async () => {
		const { rerender } = render(LoginPage, { data: { ...data, sessionExpired: true }, form: null });
		expect(screen.getByText(EXPIRED)).toBeVisible();

		await rerender({ data });
		expect(screen.queryByText(EXPIRED)).toBeNull();
	});

	it('says above all that the last action was not recorded, until there is a wrong password to tell', async () => {
		const ended = { ...data, sessionExpired: true, notSaved: true };
		const { rerender } = render(LoginPage, { data: ended, form: null });
		expect(screen.getByText(NOT_SAVED)).toBeVisible();
		expect(screen.queryByText(EXPIRED)).toBeNull();

		await rerender({ data: ended, form: { error: WRONG } });
		expect(said()).toBe(WRONG);
		// Unseen, it still holds its place.
		expect(screen.getByText(NOT_SAVED)).not.toBeVisible();
	});

	it.each([
		['fails', { type: 'error', status: 500, error: { message: 'Internal Error' } }, 'L’opération n’a pas abouti. Réessayez.'],
		['cannot be reached', { type: 'error', error: { message: 'Failed to fetch' } }, 'Pas de réponse du serveur. Réessayez.'],
	] as const)('says that the server %s, and keeps the address', async (_, result, words) => {
		answerWith(result as never);
		render(LoginPage, { data, form: null });
		const address = screen.getByLabelText<HTMLInputElement>('Adresse email');
		await fireEvent.input(address, { target: { value: 'Nina@exemple.fr' } });

		await fireEvent.submit(address.form!);
		await pass(0);

		expect(said()).toBe(words);
		expect(screen.getByLabelText<HTMLInputElement>('Adresse email').value).toBe('Nina@exemple.fr');
		expect(button()).toBeEnabled();
	});

	it('does not bring back an older refusal while the try after a failure is on its way', async () => {
		answerWith({ type: 'error', error: { message: 'Failed to fetch' } } as never);
		render(LoginPage, { data, form: { error: WRONG } });
		const form = screen.getByLabelText<HTMLInputElement>('Adresse email').form!;
		await fireEvent.submit(form);
		await pass(0);

		answerWith(new Promise(() => {}));
		await fireEvent.submit(form);
		await pass(0);

		expect(said()).toBe('');
	});

	it('leads to « Mot de passe oublié ? »', () => {
		render(LoginPage, { data, form: null });
		expect(screen.getByRole('link', { name: 'Mot de passe oublié ?' })).toHaveAttribute('href', '/forgot-password');
	});
});

describe('past the limit', () => {
	it('counts the minutes down as the server says them, and frees the button by itself', async () => {
		left = 900;
		render(LoginPage, { data, form: tooMany(900) });
		await tick();
		expect(said()).toBe(minutes(15));
		expect(button()).toBeDisabled();

		left = 840;
		await pass(10);
		expect(server).toHaveBeenLastCalledWith('/login/wait', expect.objectContaining({ cache: 'no-store' }));
		expect(said()).toBe(minutes(14));

		// The same figure twice: the question is asked again all the same.
		await pass(10);
		await pass(10);
		expect(server).toHaveBeenCalledTimes(3);

		left = 45;
		await pass(10);
		expect(said()).toBe(minutes(1));
		left = 0;
		await pass(10);
		expect(said()).toBe('');
		expect(button()).toBeEnabled();

		// Free: nothing more is asked.
		server.mockClear();
		await pass(60);
		expect(server).not.toHaveBeenCalled();
	});

	it('asks as soon as the wait should be over', async () => {
		left = 0;
		render(LoginPage, { data: { ...data, wait: 3 }, form: null });
		await pass(3);
		expect(button()).toBeEnabled();
	});

	it('is waiting already when the page is loaded again, or opened in another tab', async () => {
		left = 500;
		render(LoginPage, { data: { ...data, wait: 500 }, form: null });
		await tick();
		expect(said()).toBe(minutes(9));
		expect(button()).toBeDisabled();
	});

	it('asks at once when a computer that slept comes back, rather than counting on', async () => {
		left = 900;
		render(LoginPage, { data, form: tooMany(900) });
		await tick();

		// Asleep: the clock of the computer moves on, its timers do not.
		vi.setSystemTime(Date.now() + 60 * 60 * 1000);
		expect(button()).toBeDisabled();
		left = 0;
		await fireEvent(document, new Event('visibilitychange'));
		await pass(0);

		expect(said()).toBe('');
		expect(button()).toBeEnabled();
	});

	it('frees the button in the end, when the server cannot be asked', async () => {
		server.mockRejectedValue(new TypeError('Failed to fetch'));
		render(LoginPage, { data: { ...data, wait: 25 }, form: null });
		await pass(20);
		expect(button()).toBeDisabled();
		await pass(5);
		expect(button()).toBeEnabled();
	});

	it('takes the word of the server after a try, and takes it away once the wait is over', async () => {
		answerWith({ type: 'failure', status: 429, location: '/', data: tooMany(120) });
		const { rerender } = render(LoginPage, { data, form: null });
		await fireEvent.submit(screen.getByLabelText<HTMLInputElement>('Adresse email').form!);
		// SvelteKit puts the answer in `form`.
		await rerender({ data, form: tooMany(120) });
		await pass(0);
		expect(said()).toBe(minutes(2));

		left = 0;
		await pass(10);
		expect(said()).toBe('');
		expect(button()).toBeEnabled();
	});
});

import { render, screen } from '@testing-library/svelte';
import { locale, waitLocale } from 'svelte-i18n';
import { beforeAll, describe, expect, it } from 'vitest';
import { setupI18n } from '../../src/lib/i18n';
import LoginPage from '../../src/routes/(auth)/login/+page.svelte';

const WRONG_PASSWORD = 'Email ou mot de passe invalide';

describe('the login page', () => {
	const data = { isAdminDomain: false, showMockCredentials: false, mockCredentials: [], csrfToken: '', notSaved: false, sessionExpired: false };
	const EXPIRED = 'Votre session a expiré. Reconnectez-vous pour continuer.';
	const NOT_SAVED = 'Votre session avait expiré : votre dernière action n’a pas été enregistrée. Reconnectez-vous, puis recommencez.';

	beforeAll(async () => {
		// The browser of the tests speaks English: its texts come first, then the French ones.
		setupI18n();
		await waitLocale();
		await locale.set('fr');
	});

	it('tells someone whose account is deactivated, and not that the password is wrong', () => {
		const refusal = { error: 'Ce compte est désactivé. Adressez-vous à un administrateur.', deactivated: true };
		render(LoginPage, { data, form: refusal });

		expect(screen.getByText(refusal.error)).toBeVisible();
		expect(screen.queryByText(WRONG_PASSWORD)).toBeNull();
	});

	it('leads to « Mot de passe oublié ? »', () => {
		render(LoginPage, { data, form: null });
		expect(screen.getByRole('link', { name: 'Mot de passe oublié ?' })).toHaveAttribute('href', '/forgot-password');
	});

	it('says in French that a password is wrong', () => {
		render(LoginPage, { data, form: { error: 'Invalid email or password' } });

		expect(screen.getByText(WRONG_PASSWORD)).toBeVisible();
	});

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

		await rerender({ data: ended, form: { error: 'Invalid email or password' } });
		expect(screen.getByText(WRONG_PASSWORD)).toBeVisible();
		expect(screen.queryByText(NOT_SAVED)).toBeNull();
	});
});

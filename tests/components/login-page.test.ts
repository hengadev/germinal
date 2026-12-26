import { render, screen } from '@testing-library/svelte';
import { locale, waitLocale } from 'svelte-i18n';
import { beforeAll, describe, expect, it } from 'vitest';
import { setupI18n } from '../../src/lib/i18n';
import LoginPage from '../../src/routes/(auth)/login/+page.svelte';

const WRONG_PASSWORD = 'Email ou mot de passe invalide';

describe('the login page', () => {
	const data = { isAdminDomain: false, showMockCredentials: false, mockCredentials: [], csrfToken: '' };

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

	it('says in French that a password is wrong', () => {
		render(LoginPage, { data, form: { error: 'Invalid email or password' } });

		expect(screen.getByText(WRONG_PASSWORD)).toBeVisible();
	});
});

import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import PasswordPage from '../../src/routes/(auth)/staff/reset-password/[token]/+page.svelte';

// Drawn on its own, as for someone signed out: outside the Staff layout, there are no toasts to ask for.
const data = {
	valid: true,
	email: 'jeanne@example.com',
	firstName: 'Jeanne',
	lastName: 'Morel',
	loginUrl: 'https://staff.germinalstudio.co/login',
	csrfToken: '',
};

describe('Staff password page, signed out', () => {
	it('leads to the login of the Staff app once the password is saved', () => {
		render(PasswordPage, { data, form: { success: 'Mot de passe défini avec succès' } });

		expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', data.loginUrl);
		expect(screen.queryByLabelText('Nouveau mot de passe')).toBeNull();
	});

	it('says why a password is refused, once, and leaves the form open', () => {
		render(PasswordPage, { data, form: { error: 'Les mots de passe ne correspondent pas' } });

		expect(screen.getAllByText('Les mots de passe ne correspondent pas')).toHaveLength(1);
		expect(screen.getByLabelText('Nouveau mot de passe')).toBeVisible();
	});
});

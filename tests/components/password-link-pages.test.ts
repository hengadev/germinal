import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import AdminPage from '../../src/routes/(auth)/admin/reset-password/[token]/+page.svelte';
import StaffPage from '../../src/routes/(auth)/staff/reset-password/[token]/+page.svelte';

// Drawn on their own, as for someone signed out: outside the layouts of the two apps, there are no toasts to ask for.
describe.each([
	{ app: 'Staff', Page: StaffPage, loginUrl: 'https://staff.germinalstudio.co/login', askWho: 'un administrateur' },
	{ app: 'Admin', Page: AdminPage, loginUrl: 'https://admin.germinalstudio.co/login', askWho: 'un autre administrateur' },
])('the page of a password link, $app', ({ Page, loginUrl, askWho }) => {
	const working = { valid: true, loginUrl, csrfToken: '' };
	const usedUp = { valid: false, loginUrl, csrfToken: '' };

	it.each(['7 jours', '24 heures'])('says how long the link works: %s', (lasts) => {
		render(Page, { data: { ...working, lasts }, form: null });
		expect(screen.getByText(`Ce lien est valable ${lasts} après son envoi.`)).toBeVisible();
	});

	it('says that the password is saved, and leads to the login of the app', () => {
		// Without JavaScript, the page is read again after the form, and by then its link is used up.
		render(Page, { data: usedUp, form: { success: true } });

		expect(screen.getByRole('heading', { name: 'Mot de passe défini avec succès' })).toBeVisible();
		expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', loginUrl);
		expect(screen.queryByLabelText('Nouveau mot de passe')).toBeNull();
	});

	it.each([
		{ when: 'the page opens', data: usedUp, form: null },
		{ when: 'the password is sent', data: working, form: { expired: true as const } },
	])('says that the link no longer works, with the two ways out, when $when', ({ data, form }) => {
		render(Page, { data, form });

		expect(screen.getByRole('heading', { name: 'Ce lien ne fonctionne plus' })).toBeVisible();
		expect(screen.getByText(/^Une invitation est valable 7 jours, un lien pour un nouveau mot de passe 24 heures\./)).toBeVisible();
		// Whoever missed the invitation asks for it again: an Admin is for an address that is not the right one.
		expect(screen.getByRole('link', { name: 'Recevoir un nouveau lien' })).toHaveAttribute('href', loginUrl.replace('/login', '/forgot-password'));
		expect(screen.getByText(new RegExp(`S’il n’arrive pas, adressez-vous à ${askWho}\\.$`))).toBeVisible();
		expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', loginUrl);
		expect(screen.queryByLabelText('Nouveau mot de passe')).toBeNull();
	});
});

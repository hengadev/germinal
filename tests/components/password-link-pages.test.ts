import { fireEvent, render, screen } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import AdminPage from '../../src/routes/(auth)/admin/reset-password/[token]/+page.svelte';
import StaffPage from '../../src/routes/(auth)/staff/reset-password/[token]/+page.svelte';
import { received } from './app-forms.ts';

const MISMATCH = 'Les mots de passe ne correspondent pas';

const password = () => screen.getByLabelText('Nouveau mot de passe') as HTMLInputElement;
const confirmation = () => screen.getByLabelText('Confirmer le mot de passe') as HTMLInputElement;

async function choose(first: string, second: string) {
	await fireEvent.input(password(), { target: { value: first } });
	await fireEvent.input(confirmation(), { target: { value: second } });
	await fireEvent.click(screen.getByRole('button', { name: 'Définir le mot de passe' }));
}

// Drawn on their own, as for someone signed out: outside the layouts of the two apps, there are no toasts to ask for.
describe.each([
	{ app: 'Staff', Page: StaffPage, loginUrl: 'https://staff.germinalstudio.co/login', askWho: 'un administrateur' },
	{ app: 'Admin', Page: AdminPage, loginUrl: 'https://admin.germinalstudio.co/login', askWho: 'un autre administrateur' },
])('the page of a password link, $app', ({ Page, loginUrl, askWho }) => {
	const working = { valid: true, email: 'noe@example.com', firstName: 'Noé', lastName: 'Lambert', loginUrl, csrfToken: '' };
	const usedUp = { valid: false, loginUrl, csrfToken: '' };

	beforeEach(() => {
		received.length = 0;
	});

	it('says that the password is saved, and leads to the login of the app', () => {
		// The page is read again after the form, and by then its link is used up.
		render(Page, { data: usedUp, form: { success: 'Mot de passe défini avec succès' } });

		expect(screen.getByRole('heading', { name: 'Mot de passe défini avec succès' })).toBeVisible();
		expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', loginUrl);
		expect(screen.queryByLabelText('Nouveau mot de passe')).toBeNull();
	});

	it('says at once that a link no longer works, with the two ways out', () => {
		render(Page, { data: usedUp });

		expect(screen.getByRole('heading', { name: 'Ce lien ne fonctionne plus' })).toBeVisible();
		expect(screen.getByText(`Demandez un nouveau lien à ${askWho}.`)).toBeVisible();
		expect(screen.getByRole('link', { name: 'Se connecter' })).toHaveAttribute('href', loginUrl);
		expect(screen.queryByLabelText('Nouveau mot de passe')).toBeNull();
	});

	it('does not send two different passwords: it says why, once, and keeps what was typed', async () => {
		render(Page, { data: working });
		await choose('une phrase de passe', 'une phrase de pasee');

		expect(received).toHaveLength(0);
		expect(screen.getByRole('alert')).toHaveTextContent(MISMATCH);
		expect(screen.getAllByText(MISMATCH)).toHaveLength(1);
		expect([password().value, confirmation().value]).toEqual(['une phrase de passe', 'une phrase de pasee']);

		await choose('une phrase de passe', 'une phrase de passe');
		expect(received).toHaveLength(1);
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('says why the server refuses a password, and leaves the form open', () => {
		render(Page, { data: working, form: { error: MISMATCH } });

		expect(screen.getAllByText(MISMATCH)).toHaveLength(1);
		expect(password()).toBeVisible();
	});
});

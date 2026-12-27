import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminAccount from '../../src/routes/(admin)/admin/change-password/+page.svelte';
import AdminLink from '../../src/routes/(auth)/admin/reset-password/[token]/+page.svelte';
import StaffLink from '../../src/routes/(auth)/staff/reset-password/[token]/+page.svelte';
import StaffAccount from '../../src/routes/(staff)/staff/change-password/+page.svelte';
import { answerWith, received, update } from './app-forms.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const field = {
	current: () => screen.getByLabelText<HTMLInputElement>('Mot de passe actuel'),
	chosen: () => screen.getByLabelText<HTMLInputElement>('Nouveau mot de passe'),
	again: () => screen.getByLabelText<HTMLInputElement>('Confirmer le nouveau mot de passe'),
};
const type = (input: HTMLInputElement, value: string) => fireEvent.input(input, { target: { value } });

/** Types every password of the form, all of them right for a new password. */
async function typeAll() {
	if (screen.queryByLabelText('Mot de passe actuel')) await type(field.current(), 'une vieille phrase');
	await type(field.chosen(), 'une phrase de passe');
	await type(field.again(), 'une phrase de passe');
}

/** What SvelteKit reports when the network is down: the status is that of the error page, not of an answer. */
const NO_ANSWER = { type: 'error', error: { message: 'Failed to fetch', status: 500 } } as const;

const account = { data: { user: { id: 'u1', email: 'noe@example.com' } }, button: 'Mettre à jour le mot de passe' };
const link = { data: { valid: true, loginUrl: '/login' }, button: 'Définir le mot de passe' };

beforeEach(() => {
	received.length = 0;
	update.mockReset();
	answerWith({ type: 'success', status: 200, location: '/', data: { success: true, message: 'Mot de passe mis à jour.' } });
});

describe.each([
	{ page: '« Changer le mot de passe » of Admin', Page: AdminAccount, ...account },
	{ page: '« Changer le mot de passe » of Staff', Page: StaffAccount, ...account },
	{ page: 'the page of a link, Admin', Page: AdminLink, ...link },
	{ page: 'the page of a link, Staff', Page: StaffLink, ...link },
])('the password form, on $page', ({ Page, data, button }) => {
	beforeEach(() => {
		render(WithToasts, { component: Page, data, form: null });
	});
	const send = () => fireEvent.click(screen.getByRole('button', { name: button }));

	it('does not send two different passwords: it says so under the second one, until they are the same', async () => {
		await typeAll();
		await type(field.again(), 'une phrase de pasee');
		expect(field.again()).toHaveAccessibleDescription('');

		await send();
		expect(received).toHaveLength(0);
		expect(field.again()).toHaveAccessibleDescription('Les deux mots de passe sont différents.');
		expect(field.again()).toBeInvalid();
		expect(field.again()).toHaveFocus();
		expect(field.chosen().value).toBe('une phrase de passe');

		await type(field.again(), 'une phrase de passe');
		expect(field.again()).toHaveAccessibleDescription('');
		await send();
		expect(received).toHaveLength(1);
	});

	it('says what is missing before it sends', async () => {
		expect(field.chosen()).toHaveAccessibleDescription('Au moins 8 caractères');

		await type(field.chosen(), 'court');
		await send();
		expect(field.chosen()).toHaveAccessibleDescription('Trop court : au moins 8 caractères.');

		await type(field.chosen(), 'une phrase de passe');
		expect(field.chosen()).toHaveAccessibleDescription('Au moins 8 caractères');
		expect(field.again()).toHaveAccessibleDescription('Retapez le nouveau mot de passe.');
		expect(received).toHaveLength(0);
	});

	it('stays, with what was typed, when no answer comes', async () => {
		answerWith(NO_ANSWER);
		await typeAll();
		await send();

		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Pas de réponse du serveur. Réessayez.'));
		expect(update).not.toHaveBeenCalled();
		expect([field.chosen().value, field.again().value]).toEqual(['une phrase de passe', 'une phrase de passe']);
		for (const input of [field.chosen(), field.again()]) expect(input).toBeValid();

		answerWith({ type: 'success', status: 200, location: '/' });
		await send();
		expect(received).toHaveLength(2);
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('sends once, however many times the button is pressed', async () => {
		let arrive = (_answer: Parameters<typeof answerWith>[0]) => {};
		answerWith(new Promise((resolve) => (arrive = resolve)));
		await typeAll();
		await send();

		const waiting = await screen.findByRole('button', { name: 'Enregistrement…' });
		await fireEvent.click(waiting);
		expect(received).toHaveLength(1);

		arrive(NO_ANSWER);
		expect(await screen.findByRole('button', { name: button })).toBeVisible();
	});

	it('shows a password with a button that says so, in French', async () => {
		const shown = () => screen.getAllByRole('button', { name: 'Afficher le mot de passe' });
		expect(shown()).toHaveLength(screen.queryByLabelText('Mot de passe actuel') ? 3 : 2);

		await fireEvent.click(shown().at(-1)!);
		expect(field.again()).toHaveAttribute('type', 'text');
		expect(field.chosen()).toHaveAttribute('type', 'password');
		expect(screen.getAllByRole('button', { name: 'Masquer le mot de passe' })).toHaveLength(1);
	});
});

describe.each([
	{ app: 'Admin', Page: AdminAccount },
	{ app: 'Staff', Page: StaffAccount },
])('« Changer le mot de passe », $app', ({ Page }) => {
	const WRONG = 'Le mot de passe actuel n’est pas le bon.';
	const send = () => fireEvent.click(screen.getByRole('button', { name: account.button }));

	it('says under the current password that it is not the right one, until it is corrected', async () => {
		const page = render(WithToasts, { component: Page, data: account.data, form: null });
		const refusal = { problems: { currentPassword: WRONG } };
		answerWith({ type: 'failure', status: 400, location: '/', data: refusal });
		update.mockImplementation(() => page.rerender({ form: refusal }));
		await typeAll();
		await send();

		await waitFor(() => expect(field.current()).toHaveFocus());
		expect(field.current()).toHaveAccessibleDescription(WRONG);
		expect(field.chosen().value).toBe('une phrase de passe');
		expect(toastsShown()).toEqual([]);

		await type(field.chosen(), 'une autre phrase');
		expect(field.current()).toHaveAccessibleDescription(WRONG);
		await type(field.current(), 'une autre vieille phrase');
		expect(field.current()).toHaveAccessibleDescription('');
	});

	it('says that the password is changed, and is ready for another one', async () => {
		render(WithToasts, { component: Page, data: account.data, form: null });
		update.mockImplementation(async () => field.chosen().form!.reset());
		await typeAll();
		await send();

		await waitFor(() => expect(toastsShown()).toEqual(['Mot de passe mis à jour.']));
		expect([field.current().value, field.chosen().value, field.again().value]).toEqual(['', '', '']);
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('says why without JavaScript too: the server draws the page again', () => {
		render(WithToasts, { component: Page, data: account.data, form: { problems: { currentPassword: WRONG } } });

		expect(field.current()).toHaveAccessibleDescription(WRONG);
	});
});

describe('« Se déconnecter », on the account page of Staff', () => {
	const server = vi.fn<typeof fetch>();
	const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
	beforeEach(() => vi.stubGlobal('fetch', server));
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('leaves the page once the server has answered: without a network, the page stays', async () => {
		server.mockRejectedValue(new TypeError('Failed to fetch'));
		render(WithToasts, { component: StaffAccount, data: account.data, form: null });
		const signOut = () => fireEvent.submit(screen.getByRole('button', { name: 'Se déconnecter' }).closest('form')!);

		await signOut();
		await waitFor(() => expect(toastsShown()).toEqual(['Réessayez dans un instant.']));
		expect(submit).not.toHaveBeenCalled();

		server.mockResolvedValue(new Response(null, { status: 204 }));
		await signOut();
		await waitFor(() => expect(submit).toHaveBeenCalledOnce());
	});
});

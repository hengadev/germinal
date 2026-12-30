import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StaffTab from '../../src/routes/(admin)/admin/team/StaffTab.svelte';
import { alertsShown } from './alerts.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const server = vi.fn<typeof fetch>();
let answer: () => Response;
/** The accounts that were asked of the server. */
const asked = () => server.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url, init]) => [url, Object.fromEntries(init!.body as FormData)]);

const phone = () => screen.getByLabelText<HTMLInputElement>(/^Numéro de téléphone/);
const type = (label: string | RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Créer le compte' }));

/** The form as the admin has filled it, the phone number aside. */
async function openForm(textMessages: boolean) {
	render(WithToasts, { component: StaffTab, textMessages });
	await fireEvent.click(screen.getByRole('button', { name: 'Ajouter un membre du Staff' }));
	await type(/^Prénom/, 'Rose');
	await type(/^Nom/, 'Martel');
	await type(/^Adresse email/, 'rose@example.com');
}

describe('Équipe, Staff', () => {
	beforeEach(() => {
		answer = () => Response.json({ success: 'Invitation envoyée à rose@example.com' }, { status: 201 });
		server.mockImplementation(async (_url, init) => (init?.method === 'POST' ? answer() : Response.json([])));
		vi.stubGlobal('fetch', server);
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('offers an invitation by SMS when texts can leave, and by email alone when they cannot', async () => {
		await openForm(false);
		expect(screen.queryByRole('radio')).toBeNull();
		await create();
		await waitFor(() => expect(asked()).toEqual([['/api/admin/team/staff', expect.objectContaining({ inviteMethod: 'email', phone: '' })]]));
	});

	it('asks for a mobile once « SMS » is chosen: until then nothing leaves, and the reason is under the field', async () => {
		await openForm(true);
		await fireEvent.click(screen.getByRole('radio', { name: 'SMS' }));
		await create();
		expect(alertsShown()).toEqual(['Il faut un numéro de mobile pour envoyer un SMS.']);

		await fireEvent.input(phone(), { target: { value: '01 42 68 53 00' } });
		await create();
		expect(alertsShown()).toEqual(['Un fixe ne reçoit pas de SMS : il faut un mobile.']);
		expect(phone()).toHaveFocus();
		expect(asked()).toEqual([]);
	});

	it('sends the number as it was typed, and says what the server says', async () => {
		await openForm(true);
		await fireEvent.click(screen.getByRole('radio', { name: 'SMS' }));
		await fireEvent.input(phone(), { target: { value: '06.12.34.56.78' } });
		await create();

		await waitFor(() => expect(toastsShown()).toEqual(['Invitation envoyée à rose@example.com']));
		expect(screen.getByRole('listitem', { name: 'Compte créé' })).toBeVisible();
		expect(asked()).toEqual([
			['/api/admin/team/staff', { firstName: 'Rose', lastName: 'Martel', email: 'rose@example.com', phone: '06.12.34.56.78', inviteMethod: 'sms' }],
		]);
		expect(screen.queryByRole('button', { name: 'Créer le compte' })).toBeNull();
	});

	it('says that the text did not leave, and leaves the time to read it', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		answer = () => Response.json({ warning: 'Le compte de Rose Martel est créé, et l’invitation est partie par email.' }, { status: 201 });
		await openForm(true);
		await fireEvent.click(screen.getByRole('radio', { name: 'SMS' }));
		await fireEvent.input(phone(), { target: { value: '06 12 34 56 78' } });
		await create();

		await waitFor(() => expect(screen.getByRole('listitem', { name: 'Le SMS n’est pas parti' })).toHaveTextContent('partie par email'));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(toastsShown()).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(3_000);
		expect(toastsShown()).toEqual([]);
	});

	it('asks for no password, stars what is required, and leaves with Enter', async () => {
		await openForm(false);
		expect(screen.queryByLabelText(/mot de passe/i)).toBeNull();
		for (const label of ['Prénom *', 'Nom *', 'Adresse email *']) expect(screen.getByLabelText(label)).toBeRequired();
		// Enter in a field presses the button of its form.
		const email = screen.getByLabelText<HTMLInputElement>('Adresse email *');
		email.form!.requestSubmit();
		await waitFor(() => expect(asked()).toHaveLength(1));
	});

	it('says under the address that it cannot be right, and keeps what is typed', async () => {
		answer = () => Response.json({ error: 'Cette adresse n’est pas valide.', field: 'email' }, { status: 400 });
		await openForm(false);
		await type(/^Adresse email/, 'nina.essai');
		await create();

		const email = screen.getByLabelText(/^Adresse email/);
		await waitFor(() => expect(email).toHaveAccessibleDescription('Cette adresse n’est pas valide.'));
		await waitFor(() => expect(email).toHaveFocus());
		expect(email).toHaveValue('nina.essai');
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('Rose');
		expect(toastsShown()).toEqual([]);
	});

	it('keeps on screen that the invitation did not leave', async () => {
		vi.useFakeTimers({ shouldAdvanceTime: true });
		answer = () => Response.json({ warning: 'Le compte est créé, mais l’invitation n’est pas partie.', unsent: true }, { status: 201 });
		await openForm(false);
		await create();
		await waitFor(() => expect(screen.getByRole('listitem', { name: 'L’invitation n’est pas partie' })).toBeVisible());
		await vi.advanceTimersByTimeAsync(60_000);
		expect(toastsShown()).toHaveLength(1);
	});

	it('asks whether to bring back the deactivated account that has the address: « Annuler » keeps the form', async () => {
		const question = 'Cette personne a déjà un compte, désactivé le 25 décembre. Le réactiver ?';
		answer = () =>
			Response.json(
				{ error: question, field: 'email', sleeping: { id: 'rose', firstName: 'Rose', lastName: 'Martel', formerRole: 'staff' } },
				{ status: 409 }
			);
		await openForm(false);
		await create();
		const dialog = within(await screen.findByRole('dialog', { name: 'Réactiver Rose Martel ?' }));
		expect(dialog.getByText(question)).toBeVisible();
		await fireEvent.click(dialog.getByRole('button', { name: 'Annuler' }));
		expect(screen.getByLabelText(/^Adresse email/)).toHaveValue('rose@example.com');

		await create();
		answer = () => Response.json({ success: 'Le compte de Rose Martel est réactivé.' });
		await fireEvent.click(await screen.findByRole('button', { name: 'Réactiver' }));
		await waitFor(() => expect(toastsShown()).toEqual(['Le compte de Rose Martel est réactivé.']));
		expect(asked().at(-1)).toEqual(['/api/admin/team/staff/reactivate', { staffId: 'rose' }]);
		expect(screen.queryByRole('button', { name: 'Créer le compte' })).toBeNull();
	});
});

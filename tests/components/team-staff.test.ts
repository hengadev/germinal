import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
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
	await fireEvent.click(screen.getByRole('button', { name: 'Ajouter un membre du staff' }));
	await type(/^Prénom/, 'Rose');
	await type(/^Nom/, 'Martel');
	await type('Adresse email', 'rose@example.com');
	await waitFor(() => expect(screen.getByLabelText(/^Mot de passe temporaire/)).toHaveValue('a-long-password'));
}

describe('Équipe, Staff', () => {
	beforeEach(() => {
		answer = () => Response.json({ success: 'Invitation de Rose Martel envoyée.' }, { status: 201 });
		server.mockImplementation(async (url, init) => {
			if (init?.method === 'POST') return answer();
			return Response.json(String(url).endsWith('generate-password') ? { password: 'a-long-password' } : []);
		});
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

		await waitFor(() => expect(toastsShown()).toEqual(['Invitation de Rose Martel envoyée.']));
		expect(screen.getByRole('listitem', { name: 'Compte créé' })).toBeVisible();
		expect(asked()).toEqual([
			['/api/admin/team/staff', { firstName: 'Rose', lastName: 'Martel', email: 'rose@example.com', phone: '06.12.34.56.78', password: 'a-long-password', inviteMethod: 'sms' }],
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
});

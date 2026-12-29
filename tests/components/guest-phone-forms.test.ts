/**
 * The forms where the team writes down the phone number of a guest: each stops
 * at a number that nobody can call, with the reason under the field, before
 * anything leaves for the server.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NewReservation from '../../src/routes/(admin)/admin/reservations/new/+page.svelte';
import Invite from '../../src/lib/components/staff/event-menu/Invite.svelte';
import { closeInviteForm, openInviteForm } from '../../src/lib/components/staff/event-menu/invite-form.svelte.ts';
import SpotForm from '../../src/lib/components/staff/event-menu/SpotForm.svelte';
import { closeSpotForm, openSpotForm } from '../../src/lib/components/staff/event-menu/spot-form.svelte.ts';
import { accept, received } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

const start = '2099-01-22T18:30:00Z';
const timeZone = 'Europe/Paris';
const server = vi.fn<typeof fetch>();

const type = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

const FORMS: [string, string, () => void][] = [
	[
		'« Ajouter un walk-in »',
		'Enregistrer',
		() => {
			render(SpotForm, { timeZone, seatings: [{ id: 's1', startTime: start, serviceKind: 'dinner', booked: 0, totalCapacity: 20, parties: [] }] as never });
			openSpotForm('walk_in');
		},
	],
	[
		'« Nouvelle réservation », in the staff app',
		'Envoyer l’invitation',
		() => {
			render(WithToasts, { component: Invite, timeZone, seatings: [{ id: 's1', dayDate: '2099-01-22', serviceKind: 'dinner', startTime: start, remaining: 20 }] });
			openInviteForm();
		},
	],
	[
		'the invitation of the admin app',
		"Créer l'invitation",
		() => {
			render(WithToasts, {
				component: NewReservation,
				form: null,
				data: { textMessages: true, sessions: [{ id: 's1', label: 'jeu. 22 janv., 19:30', availableCapacity: 20, priceAmount: null, currency: 'EUR' }] },
			});
			fireEvent.change(screen.getByLabelText(/^Séance/), { target: { value: 's1' } });
		},
	],
];

describe.each(FORMS)('%s', (_name, button, open) => {
	beforeEach(() => {
		// Without animations, which the browser of the tests does not have.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		server.mockImplementation(async (_action, init) => {
			// The page read again after a save asks first whether the server answers.
			if (init?.body) received.push(init.body as FormData);
			return Response.json({ type: 'success', status: 200, data: {} });
		});
		vi.stubGlobal('fetch', server);
		accept('');
		received.length = 0;
	});
	afterEach(() => {
		closeSpotForm();
		closeInviteForm();
		vi.unstubAllGlobals();
	});

	/** Without the places that wait for a sentence. */
	const said = () => screen.queryAllByRole('alert').map((place) => place.textContent!.trim()).filter(Boolean);

	it('stops at a wrong number, and sends a good one as it was typed', async () => {
		open();
		await screen.findByLabelText(/^Téléphone/);
		await type(/^Prénom/, 'Alice');
		await type(/^Nom\b/, 'Martin');
		await type(/^E-?mail/, 'alice@example.com');
		await type(/^Téléphone/, '06 12 34');
		const send = screen.getByRole('button', { name: button });
		await fireEvent.click(send);

		expect(said()).toEqual([expect.stringMatching(/^Numéro non valide\./)]);
		expect(screen.getByLabelText(/^Téléphone/)).toHaveFocus();
		expect(received).toEqual([]);

		await type(/^Téléphone/, '06.12.34.56.78');
		expect(said()).toEqual([]);
		await fireEvent.click(send);
		await waitFor(() => expect(received.map((form) => form.get('phone'))).toEqual(['06.12.34.56.78']));
	});
});

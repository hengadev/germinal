import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartyCard from '../../src/lib/components/staff/arrivees/PartyCard.svelte';
import { accept, answerWith, received, refuse, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const seating = (id: string, startTime: string) => ({ id, startTime, booked: 13, totalCapacity: 24, parties: [] });

/** The card of Greta Olsen, at 19 h 00, for someone who has these permissions. */
function drawCard(permissions: { canSettle?: boolean; canMove?: boolean; canCheckIn?: boolean }, paid: object = {}) {
	render(WithToasts, {
		component: PartyCard,
		party: { id: 'r1', guestName: 'Greta Olsen', quantity: 2, arrived: 0, balanceAmount: 13000, balanceSettledAt: null, currency: 'EUR', ...paid },
		fields: { guestList: true, dietary: false, contact: false },
		timeZone: 'Europe/Paris',
		moveTargets: [seating('s2', '2026-12-25T20:15:00Z'), seating('s3', '2026-12-25T21:30:00Z')],
		...permissions,
	});
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('the card of a party, when an action is refused', () => {
	beforeEach(() => {
		// Without animations, which the browser of the tests does not have.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		received.length = 0;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('says why, even to someone who cannot let people in, and reads the list again', async () => {
		refuse('Le solde de cette réservation est déjà réglé.');
		drawCard({ canSettle: true });
		await press('Réglé');

		// Next to the card and not in it: the list may have put it elsewhere.
		await waitFor(() => expect(toastsShown()).toEqual(['Le solde de cette réservation est déjà réglé.']));
		expect(screen.getByRole('listitem', { name: 'Greta Olsen' })).toBeVisible();
		expect(screen.getByRole('article')).not.toHaveTextContent('déjà réglé');
		expect(refreshAll).toHaveBeenCalledOnce();
	});

	it('leaves the choice of another time open, and closes it once the party is moved', async () => {
		refuse('Il ne reste que 1 place à 21 h 15.');
		drawCard({ canMove: true });
		await press('Déplacer Greta Olsen');
		await press(/^21 h 15/);
		await waitFor(() => expect(toastsShown()).toEqual(['Il ne reste que 1 place à 21 h 15.']));

		accept('');
		await waitFor(() => expect(screen.getByRole('button', { name: /^22 h 30/ })).toBeEnabled());
		await press(/^22 h 30/);
		await waitFor(() => expect(screen.getByRole('button', { name: 'Déplacer Greta Olsen' })).toBeVisible());
		expect(received.map((form) => form.get('toSeatingId'))).toEqual(['s2', 's3']);
		expect(toastsShown()).toHaveLength(1);
	});

	it('stays, with the choice that was open, when nothing comes back', async () => {
		answerWith({ type: 'error', error: new TypeError('Failed to fetch') as never });
		drawCard({ canMove: true });
		await press('Déplacer Greta Olsen');
		await press(/^21 h 15/);
		await waitFor(() => expect(toastsShown()).toEqual(['Pas de réseau. Réessayez dans un instant.']));

		expect(screen.getByRole('listitem', { name: 'Greta Olsen' })).toBeVisible();
		await waitFor(() => expect(screen.getByRole('button', { name: /^21 h 15/ })).toBeEnabled());
		// SvelteKit would put an error page in place of the list.
		expect(update).not.toHaveBeenCalled();
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it('has nothing to say when the action is accepted', async () => {
		accept('');
		drawCard({ canSettle: true });
		await press('Réglé');
		await waitFor(() => expect(received).toHaveLength(1));

		expect(toastsShown()).toEqual([]);
		expect(refreshAll).not.toHaveBeenCalled();
	});
});

describe('what the card of a party says is left to pay', () => {
	const settledAt = new Date('2026-12-25T18:05:00Z');

	it('leaves out what a gift card paid at the door', () => {
		drawCard({ canSettle: true }, { giftCardPaidAtDoor: 3500 });
		expect(screen.getByText(/^Reste sur place 95,00/)).toBeVisible();
		expect(screen.getByRole('button', { name: 'Réglé' })).toBeVisible();
	});

	it('asks for the difference only, after a party that had paid grew', () => {
		drawCard({ canSettle: true }, { balanceAmount: 34000, balanceSettledAmount: 25500 });
		expect(screen.getByText(/^Reste sur place 85,00/)).toBeVisible();
	});

	it('says it is settled once nothing is due', () => {
		drawCard({ canSettle: true }, { balanceSettledAmount: 13000, balanceSettledAt: settledAt, balanceSettledByName: 'Jean Porte' });
		expect(screen.getByText('Solde réglé')).toBeVisible();
		expect(screen.queryByText(/Reste sur place/)).toBeNull();
		expect(screen.queryByRole('button', { name: 'Réglé' })).toBeNull();
	});
});

/**
 * A form of the staff app that leaves, and whose answer never comes. SvelteKit would put an
 * error page in place of the app: here what was typed stays, the reason comes where the
 * others do, and the same form can be sent again.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CancelRefundSheet from '../../src/lib/components/staff/arrivees/CancelRefundSheet.svelte';
import { closeCancelRefund, openCancelRefund } from '../../src/lib/components/staff/arrivees/cancel-refund.svelte.ts';
import GiftCardSheet from '../../src/lib/components/staff/arrivees/GiftCardSheet.svelte';
import { closeGiftCard, openGiftCard } from '../../src/lib/components/staff/arrivees/gift-card-form.svelte.ts';
import PartySizeSheet from '../../src/lib/components/staff/arrivees/PartySizeSheet.svelte';
import { closePartySize, openPartySize } from '../../src/lib/components/staff/arrivees/party-size.svelte.ts';
import CloseBookings from '../../src/lib/components/staff/event-menu/CloseBookings.svelte';
import { closeCloseBookingsForm, openCloseBookingsForm } from '../../src/lib/components/staff/event-menu/close-bookings-form.svelte.ts';
import Invite from '../../src/lib/components/staff/event-menu/Invite.svelte';
import { closeInviteForm, openInviteForm } from '../../src/lib/components/staff/event-menu/invite-form.svelte.ts';
import SpotForm from '../../src/lib/components/staff/event-menu/SpotForm.svelte';
import { closeSpotForm, openSpotForm } from '../../src/lib/components/staff/event-menu/spot-form.svelte.ts';
import SheetMessage from '../../src/lib/components/staff/SheetMessage.svelte';
import Scanner from '../../src/lib/components/staff/scanner/Scanner.svelte';
import { closeScanOverlay, openScanOverlay, scanOverlay } from '../../src/lib/components/staff/scanner/scan-overlay.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import Tasks from '../../src/routes/(staff)/staff/taches/+page.svelte';
import { accept, answerWith, received, update } from './app-forms.ts';
import { goto, preloadData, refreshAll } from './app-navigation.ts';
import { page } from './app-state.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/offline/snapshot-store.ts', async (original) => ({
	...(await original<object>()),
	findPartyByHash: async () => ({ id: 'r1', guestName: 'Greta Olsen', quantity: 2, arrived: 0, balance: null, isComp: false, dietaryRequirements: null }),
}));

const NO_NETWORK = 'Pas de réseau. Réessayez dans un instant.';
const timeZone = 'Europe/Paris';
const startTime = '2099-01-22T18:30:00Z';
const party = { reservationId: 'r1', guestName: 'Greta Olsen', quantity: 2, seatingLabel: '19 h 30', currency: 'EUR' };
const seating = { id: 's1', dayDate: '2099-01-22', serviceId: 'v1', serviceKind: 'dinner', startTime };

const server = vi.fn<typeof fetch>();
/** Nothing comes back: neither to a form of SvelteKit, nor to an action called by hand. */
function noAnswer() {
	answerWith({ type: 'error', error: new TypeError('Failed to fetch') as never });
	server.mockImplementation(async (_action, init) => {
		received.push(init!.body as FormData);
		throw new TypeError('Failed to fetch');
	});
}
/** The server answers that it has failed. */
function crash() {
	answerWith({ type: 'error', status: 500, error: { status: 500, message: 'Internal Error' } as never });
	server.mockImplementation(async () => Response.json({ type: 'error', error: { message: 'Internal Error' } }, { status: 500 }));
}
function answers() {
	accept('');
	server.mockImplementation(async (action, init) => {
		// Before reading the page again, the app asks whether the server answers: no form.
		if (action !== '/staff/ping') received.push(init!.body as FormData);
		return Response.json({ type: 'success', status: 200, data: { giftCardBalance: 5000 } });
	});
}

const draw = (component: unknown, props = {}) => render(WithToasts, { component: component as never, ...props });
const type = (label: RegExp, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
const press = (name: string | RegExp) => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));

beforeEach(() => {
	// Without animations, which the browser of the tests does not have.
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	vi.stubGlobal('fetch', server);
	received.length = 0;
	onlineState.online = true;
});
afterEach(() => {
	cleanup();
	page.form = null;
	for (const close of [closeCancelRefund, closeGiftCard, closePartySize, closeCloseBookingsForm, closeInviteForm, closeSpotForm, closeScanOverlay]) close();
	vi.unstubAllGlobals();
});

/** Draws a sheet, opens it and types what it needs. Gives what opens it again. */
type Open = () => Promise<() => void> | (() => void);
const SHEETS: [string, Open, RegExp][] = [
	[
		'« Ajouter un walk-in »',
		async () => {
			draw(SpotForm, { timeZone, seatings: [{ id: 's1', startTime, serviceKind: 'dinner', booked: 0, totalCapacity: 20, parties: [] }] });
			const open = () => openSpotForm('walk_in');
			flushSync(open);
			await type(/^Prénom/, 'Alma');
			return open;
		},
		/^Enregistrer/,
	],
	[
		'« Nouvelle invitation (offerte) »',
		async () => {
			draw(Invite, { timeZone, seatings: [{ ...seating, remaining: 20 }] });
			flushSync(openInviteForm);
			await type(/^Prénom/, 'Alma');
			await type(/^E-?mail/, 'alma@example.com');
			return openInviteForm;
		},
		/^Envoyer/,
	],
	[
		'« Fermer aux réservations »',
		() => {
			draw(CloseBookings, { timeZone, isAdmin: false, seatings: [{ ...seating, endTime: '2099-01-22T20:30:00Z', closed: false }] });
			flushSync(openCloseBookingsForm);
			return openCloseBookingsForm;
		},
		/^Fermer le dîner/,
	],
	[
		'« Modifier le nombre »',
		async () => {
			draw(PartySizeSheet);
			const open = () => openPartySize({ ...party, total: 17000, balance: 13000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, depositPaid: 4000, checkedIn: 0, isComp: false, availableCapacity: 10, refundPolicy: null, seatingStart: startTime, canRefund: false });
			flushSync(open);
			await press('Une personne de plus');
			return open;
		},
		/^Confirmer/,
	],
	[
		'« Annuler la réservation »',
		() => {
			draw(CancelRefundSheet);
			const open = () => openCancelRefund('cancel', { ...party, paidOnline: 4000, refundable: 4000, suggested: 4000, guestReach: 'email', collectedOnSite: 0 });
			flushSync(open);
			return open;
		},
		/^Annuler la réservation/,
	],
	[
		'« Rembourser »',
		async () => {
			draw(CancelRefundSheet);
			const open = () => openCancelRefund('refund', { ...party, paidOnline: 4000, refundable: 4000, suggested: null, guestReach: 'email', collectedOnSite: 0 });
			flushSync(open);
			await type(/^Montant/, '15');
			return open;
		},
		/^Rembourser/,
	],
	[
		'« Carte cadeau »',
		async () => {
			draw(GiftCardSheet);
			const open = () => openGiftCard({ ...party, balance: 13000 });
			flushSync(open);
			await type(/^Code/, 'GERM-1234-5678');
			return open;
		},
		/^Vérifier/,
	],
];

describe.each(SHEETS)('%s', (_name, open, button) => {
	it('stays open and says that nothing came back, then can be sent again', async () => {
		noAnswer();
		await open();
		expect(screen.queryByRole('alert')).toBeNull();
		await press(button);

		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(NO_NETWORK));
		// The error page of SvelteKit comes from here.
		expect(update).not.toHaveBeenCalled();
		expect(onlineState.online).toBe(false);
		expect(received).toHaveLength(1);

		answers();
		await waitFor(() => expect(within(screen.getByRole('dialog')).getByRole('button', { name: button })).toBeEnabled());
		await press(button);
		await waitFor(() => expect(received).toHaveLength(2));
		await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
	});

	it('has forgotten it when it is opened again', async () => {
		noAnswer();
		const again = await open();
		await press(button);
		await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
		await press('Fermer');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

		flushSync(again);
		expect(screen.getByRole('dialog')).toBeVisible();
		expect(screen.queryByRole('alert')).toBeNull();
	});

	it('stays open when the server fails: the network is not to blame', async () => {
		crash();
		await open();
		await press(button);
		await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('L’opération n’a pas abouti. Réessayez dans un instant.'));
		expect(update).not.toHaveBeenCalled();
		expect(onlineState.online).toBe(true);
	});
});

describe.each(SHEETS.filter(([name]) => /nombre|réservation »$|Rembourser/.test(name) && !/Nouvelle|aux/.test(name)))('%s', (_name, open, button) => {
	it('does not take the success of the operation before for its own', async () => {
		// What the page still has of it: the same party, a moment ago.
		page.form = { reservationId: 'r1', changeParty: true, message: 'C’est fait.' };
		noAnswer();
		await open();
		await press(button);
		await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
		expect(toastsShown()).toEqual([]);
		expect(screen.getByRole('dialog')).toBeVisible();
	});
});

describe.each([
	['« Ajouter un walk-in »', SHEETS[0], 'clientId'],
	['« Nouvelle invitation (offerte) »', SHEETS[1], 'attempt'],
] as const)('%s, sent again', (_name, [, open, button], field) => {
	it('says that it is the same party, and keeps what was typed', async () => {
		noAnswer();
		await open();
		await press(button);
		await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
		expect(screen.getByLabelText(/^Prénom/)).toHaveValue('Alma');
		await press(button);
		await waitFor(() => expect(received).toHaveLength(2));

		const [first, second] = received.map((form) => form.get(field));
		expect(first).toMatch(/^[0-9a-f-]{36}$/);
		expect(second).toBe(first);
	});

	// A walk-in keeps what was typed: its number stays with it until an answer comes.
	it('once closed, starts another party for an invitation, not for a walk-in', async () => {
		noAnswer();
		await open();
		await press(button);
		await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
		await press('Fermer');
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

		flushSync(() => (field === 'clientId' ? openSpotForm('walk_in') : openInviteForm()));
		expect(screen.queryByRole('alert')).toBeNull();
		await type(/^Prénom/, 'Marc');
		if (field === 'attempt') await type(/^E-?mail/, 'marc@example.com');
		await press(button);
		await waitFor(() => expect(received).toHaveLength(2));
		expect(received[1].get(field) === received[0].get(field)).toBe(field === 'clientId');
	});
});

describe('the reason, just above the button', () => {
	it('has its place kept: the sheet does not move when it comes', async () => {
		const { container, rerender } = render(SheetMessage, { message: null });
		const place = container.querySelector('p')!;
		expect(place).toHaveClass('min-h-5');
		await rerender({ message: NO_NETWORK });
		expect(screen.getByRole('alert')).toHaveTextContent(NO_NETWORK);
		expect(place).toContainElement(screen.getByRole('alert'));
	});
});

describe('the status of a task', () => {
	const choose = (status: string) => fireEvent.change(screen.getByLabelText('Statut de la tâche'), { target: { value: status } });

	it('goes back to the one that is saved, and can be chosen again', async () => {
		noAnswer();
		draw(Tasks, { form: null, data: { groups: [{ event: { id: 'e1', titleFr: 'Table d’hiver', titleEn: null }, tasks: [{ id: 't1', title: 'Vérifier les allergies', description: null, status: 'pending' }] }] } });
		await choose('done');
		await waitFor(() => expect(toastsShown()).toEqual([NO_NETWORK]));
		expect(screen.getByRole('listitem', { name: 'Vérifier les allergies' })).toBeInTheDocument();
		expect(screen.getByLabelText('Statut de la tâche')).toHaveValue('pending');
		expect(update).not.toHaveBeenCalled();

		answers();
		await choose('done');
		await waitFor(() => expect(received.map((form) => form.get('status'))).toEqual(['done', 'done']));
		await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());
	});
});

describe('a scan', () => {
	const scan = async () => {
		draw(Scanner, { eventId: 'e1' });
		await fireEvent.input(screen.getByPlaceholderText(/^Simuler/), { target: { value: 'un-billet' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Simuler' }));
	};

	it('looks in the phone’s copy when nothing comes back', async () => {
		noAnswer();
		await scan();
		expect(await screen.findByText('Greta Olsen')).toBeInTheDocument();
		expect(screen.getByText(/^Données du téléphone/)).toBeInTheDocument();
		expect(onlineState.online).toBe(false);
	});

	it('« Chercher un nom » does not close the scanner before the list can open', async () => {
		noAnswer();
		preloadData.mockResolvedValue({ type: 'error' });
		flushSync(() => openScanOverlay([{ eventId: 'e1' }]));
		draw(Scanner, { eventId: 'e1' });
		const search = () => fireEvent.click(screen.getByRole('button', { name: 'Chercher un nom' }));
		await search();
		await waitFor(() => expect(toastsShown()).toEqual(['Réessayez dans un instant.']));
		expect(scanOverlay.eventId).toBe('e1');
		expect(goto).not.toHaveBeenCalled();

		preloadData.mockResolvedValue({ type: 'loaded' });
		await search();
		await waitFor(() => expect(scanOverlay.eventId).toBeNull());
		expect(goto).toHaveBeenCalledWith('/staff/events/e1?onglet=arrivees', { replace: false });
	});

	it('does not take a failure of the server for a lack of network', async () => {
		crash();
		await scan();
		expect(await screen.findByText('Billet inconnu.')).toBeInTheDocument();
		expect(onlineState.online).toBe(true);
	});
});

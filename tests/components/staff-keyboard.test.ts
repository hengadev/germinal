/**
 * The staff app with a keyboard, or a screen reader: where the keyboard is before a sheet and
 * after it, what the door hears of an arrival, and where the keyboard goes once what had it
 * is gone.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import IOSInstallSheet from '../../src/lib/components/install/IOSInstallSheet.svelte';
import { installOffer } from '../../src/lib/components/install/install-prompt.svelte.ts';
import Arrivees from '../../src/lib/components/staff/arrivees/Arrivees.svelte';
import { arrivalSaid } from '../../src/lib/components/staff/arrivees/arrival-said.svelte.ts';
import CancelRefundSheet from '../../src/lib/components/staff/arrivees/CancelRefundSheet.svelte';
import { closeCancelRefund, openCancelRefund } from '../../src/lib/components/staff/arrivees/cancel-refund.svelte.ts';
import GiftCardSheet from '../../src/lib/components/staff/arrivees/GiftCardSheet.svelte';
import { closeGiftCard, openGiftCard } from '../../src/lib/components/staff/arrivees/gift-card-form.svelte.ts';
import PartySizeSheet from '../../src/lib/components/staff/arrivees/PartySizeSheet.svelte';
import { closePartySize, openPartySize } from '../../src/lib/components/staff/arrivees/party-size.svelte.ts';
import RemovePartySheet from '../../src/lib/components/staff/arrivees/RemovePartySheet.svelte';
import { closeRemoveParty, openRemoveParty } from '../../src/lib/components/staff/arrivees/remove-party.svelte.ts';
import CloseBookings from '../../src/lib/components/staff/event-menu/CloseBookings.svelte';
import { closeCloseBookingsForm, openCloseBookingsForm } from '../../src/lib/components/staff/event-menu/close-bookings-form.svelte.ts';
import Invite from '../../src/lib/components/staff/event-menu/Invite.svelte';
import { closeInviteForm, openInviteForm } from '../../src/lib/components/staff/event-menu/invite-form.svelte.ts';
import SpotForm from '../../src/lib/components/staff/event-menu/SpotForm.svelte';
import { closeSpotForm, openSpotForm } from '../../src/lib/components/staff/event-menu/spot-form.svelte.ts';
import EventPicker from '../../src/lib/components/staff/nav/EventPicker.svelte';
import { closeEventPicker, pickEvent } from '../../src/lib/components/staff/nav/event-picker.svelte.ts';
import ArrivalConflictsSheet from '../../src/lib/components/staff/offline/ArrivalConflictsSheet.svelte';
import SignOutSheet from '../../src/lib/components/staff/offline/SignOutSheet.svelte';
import ScanOverlay from '../../src/lib/components/staff/scanner/ScanOverlay.svelte';
import { closeScanOverlay, openScanOverlay } from '../../src/lib/components/staff/scanner/scan-overlay.svelte.ts';
import { refreshQueueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { settleSentArrivals } from '../../src/lib/staff/offline/pending-arrivals.svelte.ts';
import { signingOut, staySignedIn } from '../../src/lib/staff/offline/sign-out.svelte.ts';
import { eventView, forgetEventView } from '../../src/lib/staff/event-view.svelte.ts';
import { newPhone, phone } from '../fixtures/phone-storage.ts';
import { accept, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => ({ detect: async () => [] }) }));

/** On a phone or a tablet, a field given the focus brings up the keyboard of the screen. */
let computer = false;
const server = vi.fn<typeof fetch>();

const timeZone = 'Europe/Paris';
const startTime = '2099-01-22T18:30:00Z';
const target = { reservationId: 'r1', guestName: 'Greta Olsen', quantity: 2, seatingLabel: '19 h 30', currency: 'EUR' };
const seating = { id: 's1', dayDate: '2099-01-22', serviceId: 'v1', serviceKind: 'dinner', startTime };

beforeEach(() => {
	computer = false;
	vi.stubGlobal('matchMedia', (query: string) => ({ matches: computer || !query.includes('pointer') }));
	vi.stubGlobal('fetch', server);
	vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
	vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
	server.mockReset();
	server.mockImplementation(async () => new Response(null, { status: 204 }));
	Element.prototype.scrollIntoView = () => {};
	Element.prototype.getAnimations = () => [];
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	onlineState.online = true;
	newPhone();
});
afterEach(async () => {
	cleanup();
	// An arrival kept on the phone, or in memory, is not for the next test.
	phone.stores.clear();
	await refreshQueueState();
	settleSentArrivals();
	for (const close of [closeCancelRefund, closeGiftCard, closePartySize, closeRemoveParty, closeCloseBookingsForm, closeInviteForm, closeSpotForm, closeEventPicker, closeScanOverlay, staySignedIn]) close();
	installOffer.showIOSSheet = false;
	arrivalSaid.text = '';
	update.mockReset();
	refreshAll.mockReset();
	document.body.replaceChildren();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

const draw = (component: unknown, props = {}) => render(WithToasts, { component: component as never, ...props });
const focused = () => document.activeElement as HTMLElement;
const onElement = (element: () => Element | null) => waitFor(() => expect(focused()).toBe(element()));

/** A button of the page, under the keyboard as it is pressed. */
function opener(label = 'Ouvrir') {
	const button = document.createElement('button');
	button.textContent = label;
	document.body.prepend(button);
	button.focus();
	return button;
}
function title() {
	const main = document.createElement('main');
	main.innerHTML = '<h1>Table d’hiver</h1>';
	document.body.prepend(main);
	return main.querySelector('h1')!;
}

describe.each<[string, () => void]>([
	['« Ajouter un walk-in »', () => (draw(SpotForm, { timeZone, seatings: [] }), flushSync(() => openSpotForm('walk_in')))],
	['« Invité déjà sur place (offert) »', () => (draw(SpotForm, { timeZone, seatings: [] }), flushSync(() => openSpotForm('comp')))],
	['« Nouvelle invitation (offerte) »', () => (draw(Invite, { timeZone, seatings: [{ ...seating, remaining: 20 }] }), flushSync(openInviteForm))],
	[
		'« Fermer aux réservations »',
		() => (
			draw(CloseBookings, { timeZone, isAdmin: false, seatings: [{ ...seating, endTime: '2099-01-22T20:30:00Z', closed: false }] }),
			flushSync(openCloseBookingsForm)
		),
	],
	['« Modifier le nombre »', () => (draw(PartySizeSheet), flushSync(() => openPartySize({ ...target, total: 17000, balance: 13000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, depositPaid: 4000, checkedIn: 0, isComp: false, availableCapacity: 10, refundPolicy: null, seatingStart: startTime, canRefund: false })))],
	['« Annuler la réservation »', () => (draw(CancelRefundSheet), flushSync(() => openCancelRefund('cancel', { ...target, paidOnline: 4000, refundable: 4000, suggested: 4000, guestReach: 'email', collectedOnSite: 0 })))],
	['« Carte cadeau »', () => (draw(GiftCardSheet), flushSync(() => openGiftCard({ ...target, balance: 13000 })))],
	['« Retirer »', () => (draw(RemovePartySheet), flushSync(() => openRemoveParty({ reservationId: 'r1', guestName: 'Greta Olsen', quantity: 2 })))],
	['« Pour quel événement ? »', () => (draw(EventPicker), flushSync(() => pickEvent('Nouvelle invitation (offerte)', [{ eventId: 'e1', title: 'Table d’hiver' }], () => {})))],
	['« Arrivées à vérifier »', () => {
		const view = draw(ArrivalConflictsSheet, { open: false, onClose: () => view.rerender({ open: false }) });
		view.rerender({ open: true });
		flushSync();
	}],
	['« Se déconnecter »', () => (draw(SignOutSheet), flushSync(() => (signingOut.lost = 2)))],
	['« Installer l’app »', () => (draw(IOSInstallSheet, { app: 'staff' }), flushSync(() => (installOffer.showIOSSheet = true)))],
	['the scanner', () => (draw(ScanOverlay, { targets: [{ eventId: 'e1', title: 'Table d’hiver' }] }), flushSync(() => openScanOverlay([{ eventId: 'e1' }])))],
])('%s', (_name, open) => {
	it('takes the keyboard when it opens, and gives it back to the button that opened it', async () => {
		const button = opener();
		open();
		const sheet = screen.getByRole('dialog');
		await waitFor(() => expect(sheet).toContainElement(focused()));
		expect(focused()).not.toHaveProperty('tagName', 'INPUT');

		await fireEvent.keyDown(focused(), { key: 'Escape' });
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
		await onElement(() => button);
	});
});

describe('once the button that opened a sheet is gone', () => {
	const openThenLose = async () => {
		const button = opener();
		draw(SpotForm, { timeZone, seatings: [] });
		flushSync(() => openSpotForm('walk_in'));
		await waitFor(() => expect(screen.getByRole('dialog')).toContainElement(focused()));
		button.remove();
		flushSync(closeSpotForm);
	};

	it('the keyboard goes to the title of the page, on a phone', async () => {
		const heading = title();
		const search = document.createElement('input');
		search.id = 'arrivees-search';
		document.body.append(search);
		await openThenLose();
		await onElement(() => heading);
	});

	it('and to the search of the list on a computer', async () => {
		computer = true;
		title();
		const search = document.createElement('input');
		search.id = 'arrivees-search';
		document.body.append(search);
		await openThenLose();
		await onElement(() => search);
	});
});

describe('the scanner', () => {
	const guest = { id: 'r1', guestName: 'Paul Martin', quantity: 3, arrived: 0, balance: null, isComp: false, dietaryRequirements: null, meal: null };

	async function scan() {
		server.mockImplementation(async (url) =>
			String(url).includes('?/scan')
				? Response.json({ type: 'success', status: 200, data: { scan: { party: guest } } })
				: new Response(null, { status: 204 })
		);
		const button = opener('Scanner');
		draw(ScanOverlay, { targets: [{ eventId: 'e1', title: 'Table d’hiver' }] });
		flushSync(() => openScanOverlay([{ eventId: 'e1' }]));
		const close = screen.getByRole('button', { name: 'Fermer le scanner' });
		await onElement(() => close);
		await fireEvent.input(screen.getByPlaceholderText(/^Simuler un scan/), { target: { value: 'un' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Simuler' }));
		const sheet = await screen.findByRole('dialog', { name: 'Paul Martin' });
		await onElement(() => within(sheet).getByRole('button', { name: 'Faire entrer' }));
		return { button, close, sheet };
	}
	const heard = () => screen.getAllByRole('status').map((area) => area.textContent!.trim());

	it('shows the guest in a window of their name, the keyboard on « Faire entrer »', async () => {
		const { close, sheet } = await scan();

		await fireEvent.keyDown(focused(), { key: 'Escape' });
		await waitFor(() => expect(sheet).not.toBeInTheDocument());
		// The scanner stays, and reads on.
		expect(screen.getByRole('dialog', { name: 'Scanner' })).toBeVisible();
		await onElement(() => close);
	});

	it('says who came in, and gives the keyboard to « Fermer le scanner », then to the page', async () => {
		const { button, close, sheet } = await scan();
		accept('');

		await fireEvent.click(within(sheet).getByRole('button', { name: 'Faire entrer' }));
		await waitFor(() => expect(heard()).toContain('Paul Martin, 3 personnes, entrées'));
		await onElement(() => close);

		await fireEvent.click(close);
		await onElement(() => button);
	});
});

const party = (id: string, guestName: string, changes: object = {}) => ({
	id,
	guestName,
	quantity: 3,
	arrived: 0,
	currency: 'EUR',
	balanceAmount: 0,
	balanceSettledAt: null,
	...changes,
});
type Party = ReturnType<typeof party>;
const listOf = (...parties: object[]) => ({
	day: '2099-01-22',
	seatings: [
		{ ...seating, endTime: '2099-01-22T20:30:00Z', booked: 9, totalCapacity: 20, parties },
		{ ...seating, id: 's2', startTime: '2099-01-22T20:15:00Z', booked: 0, totalCapacity: 20, parties: [] },
	],
});
const jeanne = party('r1', 'Jeanne Faure');
const oscar = party('r2', 'Oscar Lemoine', { quantity: 2 });
const lina = party('r3', 'Lina Morel', { quantity: 1 });

/** The list of the Day, and what reads it again with other parties. */
function drawList(parties: Party[], permissions: object = { canCheckIn: true }) {
	forgetEventView();
	const view = draw(Arrivees, {
		list: listOf(...parties),
		fields: { guestList: true, dietary: false, contact: false },
		timeZone,
		...permissions,
	});
	return async (...next: object[]) => {
		await view.rerender({ list: listOf(...next) });
	};
}
const card = (name: string) => screen.getByRole('article', { name });
const button = (name: string) => screen.getByRole('button', { name });
const admit = (name: string) => button(`Faire entrer ${name}`);
const menuOf = (name: string) => button(`Actions pour ${name}`);
const press = async (element: HTMLElement) => {
	element.focus();
	await fireEvent.click(element);
};
/** As SvelteKit does once a form has succeeded: the page is read again, the focus left on nothing. */
function thenReads(read: () => Promise<void>) {
	accept('');
	update.mockImplementation(async () => {
		await read();
		focused().blur();
	});
}

describe('an arrival', () => {
	it('puts the keyboard on « Confirmer », never on the number, and back on « Entrer » with Escape', async () => {
		drawList([jeanne]);
		await press(admit('Jeanne Faure'));
		await onElement(() => button('Confirmer'));

		await fireEvent.keyDown(focused(), { key: 'Escape' });
		await onElement(() => admit('Jeanne Faure'));
		expect(screen.queryByRole('button', { name: 'Confirmer' })).toBeNull();
	});

	it('leaves the keyboard on the name of a line that is opened or closed there', async () => {
		drawList([jeanne]);
		await press(button('Jeanne Faure'));
		expect(button('Confirmer')).toBeVisible();
		await onElement(() => button('Jeanne Faure'));
		await press(button('Jeanne Faure'));
		await onElement(() => button('Jeanne Faure'));
		expect(screen.queryByRole('button', { name: 'Confirmer' })).toBeNull();
	});

	it('is said aloud, and the keyboard is on the « Faire entrer » of the next guest', async () => {
		const read = drawList([jeanne, oscar, lina]);
		await press(admit('Jeanne Faure'));
		thenReads(() => read({ ...jeanne, arrived: 3 }, oscar, lina));
		await press(button('Confirmer'));

		await onElement(() => admit('Oscar Lemoine'));
		expect(arrivalSaid.text).toBe('Jeanne Faure, 3 personnes, entrées');
		// The page is not left for the address of the form, without its tab, its meal and its hour.
		expect(update).toHaveBeenCalledExactlyOnceWith({ navigate: false });
	});

	it('opens or confirms once for Enter held down, and lets the other keys through', async () => {
		drawList([jeanne]);
		expect(await fireEvent.keyDown(admit('Jeanne Faure'), { key: 'Enter', repeat: true })).toBe(false);
		expect(await fireEvent.keyDown(admit('Jeanne Faure'), { key: 'Tab', repeat: true })).toBe(true);
		await press(admit('Jeanne Faure'));
		expect(await fireEvent.keyDown(button('Confirmer'), { key: 'Enter', repeat: true })).toBe(false);
		expect(await fireEvent.keyDown(button('Confirmer'), { key: 'ArrowDown', repeat: true })).toBe(true);
	});

	it('of the last of the list goes on with those above, one person said as one', async () => {
		const read = drawList([jeanne, lina]);
		await press(admit('Lina Morel'));
		thenReads(() => read(jeanne, { ...lina, arrived: 1 }));
		await press(button('Confirmer'));

		await onElement(() => admit('Jeanne Faure'));
		expect(arrivalSaid.text).toBe('Lina Morel, 1 personne, entrée');
	});

	it.each([
		['with keys, comes into sight', true, 1],
		['under a finger, does not move the page', false, 0],
	])('whose next guest is above the screen: %s', async (_name, keys, moves) => {
		const read = drawList([jeanne, lina]);
		const matches = Element.prototype.matches;
		vi.spyOn(Element.prototype, 'matches').mockImplementation(function (this: Element, selector: string) {
			return selector === ':focus-visible' ? keys : matches.call(this, selector);
		});
		vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: -900, bottom: -740 } as DOMRect);
		const moved = vi.spyOn(Element.prototype, 'scrollTop', 'set');
		await press(admit('Lina Morel'));
		thenReads(() => read(jeanne, { ...lina, arrived: 1 }));
		await press(button('Confirmer'));

		await onElement(() => admit('Jeanne Faure'));
		await new Promise((done) => setTimeout(done, 20));
		expect(moved).toHaveBeenCalledTimes(moves);
	});

	it('of the only guest still expected leaves the keyboard on the page’s title, not on nothing', async () => {
		const heading = title();
		const read = drawList([jeanne]);
		await press(admit('Jeanne Faure'));
		thenReads(() => read({ ...jeanne, arrived: 3 }));
		await press(button('Confirmer'));
		await onElement(() => heading);
	});

	it('without a network is said too, and the next guest is up', async () => {
		onlineState.online = false;
		drawList([jeanne, oscar]);
		await press(admit('Jeanne Faure'));
		await press(button('Confirmer'));

		await onElement(() => admit('Oscar Lemoine'));
		expect(arrivalSaid.text).toBe('Jeanne Faure, 3 personnes, entrées');
	});
});

describe('the keyboard on a card', () => {
	const everything = { canCheckIn: true, canCorrect: true, canSettle: true, canMove: true, canChangeParty: true, canCancelRefund: true };
	/** Opens the ⋮ of a card with the keyboard, and picks an entry. */
	async function choose(name: string, entry: string) {
		menuOf(name).focus();
		await fireEvent.keyDown(menuOf(name), { key: 'Enter' });
		await fireEvent.click(await screen.findByRole('menuitem', { name: entry }));
	}

	it('comes back to the ⋮ once the sheet opened from it closes', async () => {
		draw(CancelRefundSheet);
		drawList([jeanne], everything);
		await choose('Jeanne Faure', 'Annuler la réservation');
		const sheet = await screen.findByRole('dialog');
		await waitFor(() => expect(sheet).toContainElement(focused()));

		await fireEvent.keyDown(focused(), { key: 'Escape' });
		await onElement(() => menuOf('Jeanne Faure'));
	});

	it('comes back to the ⋮ with « Fermer » of « Déplacer », and after a move', async () => {
		const read = drawList([jeanne], everything);
		await choose('Jeanne Faure', 'Déplacer');
		await waitFor(() => expect(focused()).toHaveTextContent('Déplacer vers'));
		await press(button('Fermer'));
		await onElement(() => menuOf('Jeanne Faure'));

		await choose('Jeanne Faure', 'Déplacer');
		await press(within(card('Jeanne Faure')).getByRole('button', { name: /^21\sh\s15/ }));
		thenReads(() => read({ ...jeanne, lastMovedAt: '2099-01-22T19:00:00Z' }));
		await press(button('Déplacer'));
		await onElement(() => menuOf('Jeanne Faure'));
	});

	it('goes from « Marquer réglé » to « Annuler », then to the ⋮ once the minute is over', async () => {
		const owing = party('r1', 'Jeanne Faure', { balanceAmount: 13000 });
		const settled = { ...owing, balanceSettledAt: '2099-01-22T19:00:00Z', balanceSettledAmount: 13000, ownUndoLeft: 1500 };
		const read = drawList([owing], { canSettle: true, canCancelRefund: true });
		thenReads(() => read(settled));
		await press(button('Jeanne Faure'));
		await press(button('Marquer réglé'));
		await onElement(() => button('Annuler le règlement de Jeanne Faure'));

		await waitFor(() => expect(focused()).toBe(menuOf('Jeanne Faure')), { timeout: 4000 });
	});

	it('goes back from « Annuler » to « Marquer réglé »', async () => {
		const owing = party('r1', 'Jeanne Faure', { balanceAmount: 13000 });
		const read = drawList([{ ...owing, balanceSettledAt: '2099-01-22T19:00:00Z', balanceSettledAmount: 13000, ownUndoLeft: 60_000 } as unknown as Party], { canSettle: true });
		server.mockImplementation(async () => Response.json({ type: 'success', status: 200, data: {} }));
		refreshAll.mockImplementation(() => read(owing));
		await press(button('Jeanne Faure'));
		await press(button('Annuler le règlement de Jeanne Faure'));
		await onElement(() => button('Marquer réglé'));
	});

	it('stays on the ⋮ after « Annuler l’arrivée », though the card is drawn anew', async () => {
		const read = drawList([{ ...jeanne, arrived: 3 }], everything);
		server.mockImplementation(async () => Response.json({ type: 'success', status: 200, data: {} }));
		refreshAll.mockImplementation(() => read(jeanne));
		screen.getByRole('group').setAttribute('open', '');
		await choose('Jeanne Faure', 'Annuler l’arrivée');
		await waitFor(() => expect(admit('Jeanne Faure')).toBeVisible());
		await onElement(() => menuOf('Jeanne Faure'));
	});

	it('stays with its party when the list is read again, and is not lost when the party leaves', async () => {
		const heading = title();
		const read = drawList([jeanne, oscar], everything);
		menuOf('Oscar Lemoine').focus();
		await read(oscar, { ...jeanne, arrived: 3 });
		await onElement(() => menuOf('Oscar Lemoine'));

		await read(jeanne);
		await onElement(() => heading);
	});

	it('goes to the card of the party just added on the spot', async () => {
		forgetEventView();
		eventView.query = '';
		draw(Arrivees, {
			list: listOf(jeanne, oscar),
			fields: { guestList: true, dietary: false, contact: false },
			timeZone,
			revealId: 'r2',
		});
		await onElement(() => card('Oscar Lemoine'));
	});
});

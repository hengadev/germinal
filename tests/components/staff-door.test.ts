/**
 * The Staff app opened without a network, on a phone that holds the copy of the Day: what the
 * door reads and records there, and when it gives way to the page that was asked for.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Door from '../../src/lib/staff/door/Door.svelte';
import { forgetEventView } from '../../src/lib/staff/event-view.svelte.ts';
import { refreshQueueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { settleSentArrivals } from '../../src/lib/staff/offline/pending-arrivals.svelte.ts';
import { sendWaitingArrivals } from '../../src/lib/staff/offline/send-arrivals.ts';
import { openCopyWithoutServer, sha256Hex, type StoredSnapshot } from '../../src/lib/staff/offline/snapshot-store.ts';
import { newPhone, phone, store, stored } from '../fixtures/phone-storage.ts';

let shown: string[] = [];
vi.mock('#lib/staff/ticket-reader.ts', () => ({
	ticketReader: async () => ({ detect: async () => shown.map((rawValue) => ({ rawValue })) })
}));

const DIET = 'Régime déclaré : voir la cuisine.';
const meal = { service: 'dinner', time: '19 h 30', expectedFrom: null, expectedUntil: '2026-12-26T21:30:00.000Z' };
const greta = {
	id: 'r1', guestName: 'Greta Olsen', quantity: 4, arrived: 1, balance: '130,00 €', isComp: false,
	dietaryDeclared: true, enteredAt: '19 h 35', meal, tokenHash: ''
};
const paul = { ...greta, id: 'r2', guestName: 'Paul Martin', quantity: 1, arrived: 0, balance: null, dietaryDeclared: false, tokenHash: 'other' };
const copy = (changes: object = {}) => ({
	eventId: 'e1', account: 'u1', signedInMark: 'signed_in=u1', firstName: 'Camille', title: 'Table d’hiver', scans: true, admitsByHand: true,
	day: '2026-12-26', endsAt: '2026-12-27T05:00:00.000Z', takenAt: '2026-12-26T18:42:00Z', timeZone: 'Europe/Paris',
	seatings: [{ id: 's1', startTime: '2026-12-26T18:30:00Z', parties: [greta, paul] }],
	...changes
});

const reload = vi.fn();
const stop = vi.fn();
const server = vi.fn<typeof fetch>();
const networkIsBack = () => server.mockImplementation(async () => new Response(null, { status: 204 }));
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
const signIn = (id = 'u1') => (document.cookie = `signed_in=${id}`);
const signOut = () => (document.cookie = 'signed_in=; max-age=0');
const queue = () => stored('arrival-queue');
const text = (element: Element) => element.textContent!.replace(/\s+/g, ' ');

/** What the page does once the phone has lost its network: null when it stays on « Pas de réseau ». */
async function openDoor(changes: object = {}) {
	store('day-snapshots', copy(changes));
	const found = await openCopyWithoutServer();
	if (!found) return null;
	const drawn = render(Door, { copy: found as StoredSnapshot });
	await seconds(0);
	return drawn;
}
const search = () => fireEvent.click(screen.getByRole('button', { name: 'Chercher un nom' }));
const row = (name: string) => screen.getByText(name).closest('li')!;
const sheet = () => screen.queryByRole('dialog');
const enter = () => fireEvent.click(within(sheet()!).getByRole('button', { name: 'Faire entrer' }));

beforeEach(async () => {
	vi.useFakeTimers({ now: new Date('2026-12-26T19:00:00Z') });
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	vi.stubGlobal('navigator', { onLine: true, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
	vi.stubGlobal('location', Object.assign(new URL('http://localhost/staff/events/e1?onglet=arrivees'), { reload }));
	vi.stubGlobal('stop', stop);
	vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
	vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	server.mockReset().mockRejectedValue(new TypeError('Failed to fetch'));
	vi.stubGlobal('fetch', server);
	shown = [];
	greta.tokenHash = await sha256Hex('greta');
	newPhone();
	signIn();
});
afterEach(async () => {
	cleanup();
	phone.closed = phone.full = false;
	phone.stores.clear();
	await refreshQueueState();
	settleSentArrivals();
	forgetEventView();
	signOut();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('whose copy opens the door', () => {
	it('that of who is signed in, until the end of the Day', async () => {
		await openDoor();
		expect(text(screen.getByRole('banner'))).toContain('Hors ligne · copie de 19 h 42');
		expect(screen.getByRole('heading', { level: 1, name: 'Table d’hiver' })).toBeInTheDocument();
		expect(document.querySelector('video')).toBeInTheDocument();
	});

	it.each([
		['the Day is over', {}, () => vi.setSystemTime(new Date('2026-12-27T05:00:00Z')), 0],
		['its person has signed out', {}, signOut, 0],
		['somebody else has signed in', {}, () => signIn('u2'), 0],
		['an earlier version does not say whose session it needs', { signedInMark: undefined }, () => {}, 1],
		['that same copy, on a browser without any cookie', { signedInMark: undefined }, signOut, 1]
	])('none when %s', async (_when, changes, before, left) => {
		before();
		expect(await openDoor(changes)).toBeNull();
		expect(stored('day-snapshots')).toHaveLength(left);
	});

	it('none on a phone that holds nothing', async () => {
		expect(await openCopyWithoutServer()).toBeNull();
	});

	it.each([
		['the Day ends', () => vi.setSystemTime(new Date('2026-12-27T05:00:00Z'))],
		['the person signs out in another tab', signOut]
	])('no guest stays on screen once %s', async (_when, ends) => {
		await openDoor();
		await search();
		await fireEvent.click(within(row('Greta Olsen')).getByRole('button'));
		ends();
		await seconds(60);
		expect(screen.queryByText('Greta Olsen')).toBeNull();
		expect(reload).toHaveBeenCalled();
	});
});

describe('the search by name', () => {
	it('says who, how many, how many are in, what is left to pay, and that a diet was declared', async () => {
		await openDoor();
		await search();
		const found = text(row('Greta Olsen'));
		for (const words of ['Greta Olsen', '4 personnes', '1 / 4 arrivé', 'Reste sur place 130,00 €', DIET]) expect(found).toContain(words);
		expect(text(row('Paul Martin'))).not.toContain('Régime');
		expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Dîner · 19 h 30');

		await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'gret' } });
		expect(screen.queryByText('Paul Martin')).toBeNull();
		expect(row('Greta Olsen')).toBeInTheDocument();
	});

	it('offers nothing that needs the server', async () => {
		await openDoor();
		await search();
		const names = screen.getAllByRole('button').map(text).join(' ');
		expect(names).not.toMatch(/réglé|Déplacer|Ajouter|Walk-in|Tâches|Compte/);
		expect(screen.queryAllByRole('link')).toEqual([]);
		expect(screen.queryByRole('navigation')).toBeNull();
	});

	it('goes back to the scanner', async () => {
		await openDoor();
		await search();
		expect(document.querySelector('video')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Scanner' }));
		expect(document.querySelector('video')).toBeInTheDocument();
	});

	it('lets nobody in for who only lets in with a Ticket', async () => {
		await openDoor({ admitsByHand: false });
		await search();
		expect(within(row('Greta Olsen')).queryByRole('button')).toBeNull();
		expect(screen.getByText('Sans billet : demandez à un administrateur.')).toBeInTheDocument();
	});

	it('is all there is for who lets in by name only', async () => {
		await openDoor({ scans: false });
		expect(document.querySelector('video')).toBeNull();
		expect(screen.queryByRole('button', { name: 'Scanner' })).toBeNull();
		expect(row('Paul Martin')).toBeInTheDocument();
	});
});

describe('an arrival recorded there', () => {
	const waits = { eventId: 'e1', reservationId: 'r1', guestName: 'Greta Olsen', guests: 3, timeZone: 'Europe/Paris', account: { id: 'u1', firstName: 'Camille' } };

	it('waits with the others, by name, and counts at once', async () => {
		await openDoor();
		await search();
		await fireEvent.click(within(row('Greta Olsen')).getByRole('button'));
		await enter();
		await seconds(1);
		expect(queue()).toEqual([expect.objectContaining({ ...waits, method: 'manual' })]);
		expect(text(row('Greta Olsen'))).toContain('4 / 4 arrivés');
		expect(text(screen.getByRole('banner'))).toContain('1 arrivée en attente');
		expect(server).not.toHaveBeenCalled();
	});

	it('waits with the others, by Ticket, even once the network is back', async () => {
		await openDoor();
		networkIsBack();
		dispatchEvent(new Event('online'));
		shown = ['https://germinalstudio.co/tickets/greta'];
		await seconds(1);
		await vi.waitFor(() => expect(sheet()).toHaveAccessibleName('Greta Olsen'));
		await enter();
		await seconds(1);
		expect(queue()).toEqual([expect.objectContaining({ ...waits, method: 'scan' })]);
		expect(server.mock.calls.every(([url]) => url === '/staff/ping')).toBe(true);
	});

	it('is sent once by the page that opens, with how long it has waited', async () => {
		await openDoor();
		await search();
		await fireEvent.click(within(row('Greta Olsen')).getByRole('button'));
		await enter();
		await seconds(120);
		expect(reload).not.toHaveBeenCalled();

		networkIsBack();
		await seconds(10);
		expect(reload).toHaveBeenCalledOnce();
		expect(queue()).toHaveLength(1);

		// The app, on the same phone: two tabs may try at once.
		server.mockClear().mockImplementation(async () => Response.json({ type: 'success', status: 200, data: { arrived: 4 } }));
		await Promise.all([sendWaitingArrivals(), sendWaitingArrivals()]);
		expect(server).toHaveBeenCalledOnce();
		const [url, request] = server.mock.calls[0];
		expect(url).toBe('/staff/events/e1?/checkIn');
		const sent = request!.body as URLSearchParams;
		expect(sent.get('account')).toBe('u1');
		expect(Number(sent.get('waited'))).toBeGreaterThanOrEqual(130_000);
		expect(queue()).toEqual([]);
	});
});

describe('the page asked for', () => {
	it('opens by itself as soon as the network is back', async () => {
		await openDoor();
		networkIsBack();
		dispatchEvent(new Event('online'));
		await seconds(0);
		expect(reload).toHaveBeenCalledOnce();
	});

	it('waits for the end of a sheet, and for the phone to have written the arrival', async () => {
		await openDoor();
		await search();
		await fireEvent.click(within(row('Greta Olsen')).getByRole('button'));
		networkIsBack();
		await seconds(30);
		expect(reload).not.toHaveBeenCalled();

		phone.closed = true;
		await enter();
		await seconds(30);
		expect(sheet()).toBeNull();
		expect(reload).not.toHaveBeenCalled();

		phone.closed = false;
		await seconds(10);
		expect(queue()).toHaveLength(1);
		expect(reload).toHaveBeenCalledOnce();
	});

	it('gives way to a sheet opened while it was on its way, and comes back for it', async () => {
		await openDoor();
		await search();
		networkIsBack();
		await seconds(10);
		expect(reload).toHaveBeenCalledOnce();
		expect(stop).not.toHaveBeenCalled();

		await fireEvent.click(within(row('Greta Olsen')).getByRole('button'));
		expect(stop).toHaveBeenCalledOnce();
		await seconds(20);
		expect(reload).toHaveBeenCalledOnce();

		await fireEvent.click(within(sheet()!).getByRole('button', { name: 'Fermer' }));
		await seconds(10);
		expect(reload).toHaveBeenCalledTimes(2);
	});

	it('does not cut a name being typed, and finds it again', async () => {
		await openDoor();
		await search();
		await seconds(8);
		networkIsBack();
		await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'gret' } });
		await seconds(2);
		expect(reload).not.toHaveBeenCalled();
		await seconds(10);
		expect(reload).toHaveBeenCalledOnce();
		expect(JSON.parse(sessionStorage.getItem('germinal:staff-event-view')!)).toMatchObject({ of: 'e1 2026-12-26', query: 'gret' });
	});
});

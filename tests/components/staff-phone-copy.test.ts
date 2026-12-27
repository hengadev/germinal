/**
 * What the phone of a Staff member keeps of the guests, for the scanner to work without a
 * network: until the end of the Day, for the person who took it. Whatever erases the copy,
 * the arrivals that wait stay.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScanResult from '../../src/lib/components/staff/scanner/ScanResult.svelte';
import Scanner from '../../src/lib/components/staff/scanner/Scanner.svelte';
import { refreshQueueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { getSnapshot, refreshSnapshot, sha256Hex } from '../../src/lib/staff/offline/snapshot-store.ts';
import AuthLayout from '../../src/routes/(auth)/+layout.svelte';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import { newPhone, phone, store, stored } from '../fixtures/phone-storage.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => ({ detect: async () => [] }) }));

const DAY = '2026-12-26';
/** 6 a.m. the next morning, as the server tells it for an Event in Paris, and in London. */
const PARIS = '2026-12-27T05:00:00.000Z';
const LONDON = '2026-12-27T06:00:00.000Z';
const camille = { id: 'u1', firstName: 'Camille' };
const sofiane = { id: 'u2', firstName: 'Sofiane' };

const party = {
	id: 'r1', guestName: 'Greta Olsen', quantity: 2, arrived: 0, balance: null, isComp: false,
	dietaryDeclared: true, enteredAt: null, meal: null, tokenHash: ''
};
const copy = (changes: object = {}) => ({
	eventId: 'e1', account: 'u1', day: DAY, endsAt: PARIS, takenAt: '2026-12-26T20:00:00Z', timeZone: 'Europe/Paris',
	seatings: [{ id: 's1', startTime: '2026-12-26T19:00:00Z', parties: [party] }],
	...changes
});
/** As version 2 of the database holds them today: the text of a diet, no end, no account. */
const oldCopy = {
	eventId: 'e1', day: DAY, takenAt: '2026-12-26T20:00:00Z', timeZone: 'Europe/Paris',
	seatings: [{ id: 's1', startTime: '2026-12-26T19:00:00Z', parties: [{ ...party, dietaryRequirements: 'Allergie au sésame' }] }]
};
const waits = { clientId: 'c1', eventId: 'e1', reservationId: 'r9', guestName: 'Paul Martin', guests: 1, method: 'scan', queuedAt: '2026-12-26T20:30:00.000Z', account: camille };
const refused = { ...waits, clientId: 'c2', error: 'Il ne reste que 1 personne attendue.' };

const server = vi.fn<typeof fetch>();
const noNetwork = () => {
	onlineState.online = false;
	server.mockRejectedValue(new TypeError('Failed to fetch'));
};
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
const copies = () => stored<{ eventId: string }>('day-snapshots');
const arrivalsStay = () => {
	expect(stored('arrival-queue')).toEqual([waits]);
	expect(stored('arrival-conflicts')).toEqual([refused]);
};

type DoorDays = { eventId: string; day: string }[];
const layoutData = (user: object = camille, doorDays: DoorDays = [{ eventId: 'e1', day: DAY }]) => ({
	user: { email: 'someone@example.com', role: 'staff', ...user },
	scanTargets: [],
	doorDays,
	headerActions: { invite: [], closeBookings: [], walkIn: [] }
});
const children = createRawSnippet(() => ({ render: () => '<p>Mes tâches</p>' }));
/** Opens the app, on a page that is not the event's. */
async function openApp(data = layoutData()) {
	const drawn = render(StaffLayout, { data: data as never, children });
	await seconds(0);
	return drawn;
}

beforeEach(() => {
	vi.useFakeTimers({ now: new Date('2026-12-26T21:00:00Z') });
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	vi.stubGlobal('fetch', server);
	newPhone();
	Object.assign(onlineState, { online: true, copyTakenAt: null });
	// The server breaks on every arrival: they wait, whatever the network.
	server.mockImplementation(async (url) =>
		String(url).includes('?/')
			? Response.json({ type: 'error', error: { message: 'Une erreur est survenue.' } }, { status: 500 })
			: new Response(null, { status: 204 })
	);
	store('arrival-queue', waits);
	store('arrival-conflicts', refused);
});
afterEach(async () => {
	cleanup();
	phone.full = phone.closed = false;
	phone.stores.clear();
	await refreshQueueState();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe.each([['with a network', () => {}], ['without a network', noNetwork]])('opening the app %s', (_how, network) => {
	beforeEach(network);

	it.each([
		['Paris', PARIS, '2026-12-27T04:59:59Z', 1],
		['Paris', PARIS, '2026-12-27T05:00:00Z', 0],
		['London', LONDON, '2026-12-27T05:59:59Z', 1],
		['London', LONDON, '2026-12-27T06:00:00Z', 0]
	])('for an Event in %s that ends at %s, at %s, leaves %i copy', async (_city, endsAt, now, left) => {
		vi.setSystemTime(new Date(now));
		store('day-snapshots', copy({ endsAt }));
		await openApp();
		expect(copies()).toHaveLength(left);
		arrivalsStay();
	});

	it('erases the copy of an earlier version, with the text of a diet', async () => {
		store('day-snapshots', oldCopy);
		await openApp();
		expect(copies()).toEqual([]);
		arrivalsStay();
	});

	it('on the login page, erases what is over and nothing else', async () => {
		store('day-snapshots', copy(), copy({ eventId: 'e2', endsAt: '2026-12-26T05:00:00Z' }), { ...oldCopy, eventId: 'e3' });
		render(AuthLayout, { children });
		await seconds(0);
		expect(copies().map(({ eventId }) => eventId)).toEqual(['e1']);
		arrivalsStay();
	});
});

describe('the app left open', () => {
	it('erases the copy when the Day ends, without a network', async () => {
		noNetwork();
		vi.setSystemTime(new Date('2026-12-27T04:58:30Z'));
		store('day-snapshots', copy());
		await openApp();
		await seconds(60);
		expect(copies()).toHaveLength(1);
		await seconds(60);
		expect(copies()).toEqual([]);
		arrivalsStay();
	});

	it('erases it as soon as the phone wakes up', async () => {
		noNetwork();
		store('day-snapshots', copy());
		await openApp();
		onlineState.copyTakenAt = '2026-12-26T20:00:00Z';
		// Asleep, a phone runs no timer.
		vi.setSystemTime(new Date('2026-12-27T09:00:00Z'));
		document.dispatchEvent(new Event('visibilitychange'));
		await seconds(0);
		expect(copies()).toEqual([]);
		expect(onlineState.copyTakenAt).toBeNull();
		arrivalsStay();
	});
});

describe('what the server has just said', () => {
	it.each<[string, DoorDays]>([
		['no Day is under way, or not of the team any more', []],
		['only another Event is', [{ eventId: 'e2', day: DAY }]],
		['it is already the next Day', [{ eventId: 'e1', day: '2026-12-27' }]]
	])('erases the copy, even on a phone whose clock is late: %s', async (_what, doorDays) => {
		vi.setSystemTime(new Date('2026-12-26T12:00:00Z'));
		store('day-snapshots', copy());
		const { rerender } = await openApp();
		expect(copies()).toHaveLength(1);

		await rerender({ data: layoutData(camille, doorDays) as never });
		await seconds(0);
		expect(copies()).toEqual([]);
		arrivalsStay();
	});

	it.each([
		[403, 'Aucun jour en cours.'],
		[403, 'Aucune affectation sur cet événement'],
		[404, 'Événement introuvable']
	])('erases it when a new one is refused: %i, %s', async (status, message) => {
		store('day-snapshots', copy());
		await openApp();
		server.mockResolvedValue(Response.json({ message }, { status }));
		expect(await refreshSnapshot('e1')).toBeNull();
		expect(copies()).toEqual([]);
		arrivalsStay();
	});

	it.each([
		['a network that asks to sign in to it', () => new Response('<html>Wi-Fi gratuit</html>', { status: 403 })],
		['a server that breaks', () => Response.json({ message: 'An unexpected error occurred' }, { status: 500 })],
		['a session that has ended', () => Response.json({ message: 'Non authentifié' }, { status: 401 })]
	])('keeps it for %s', async (_what, answer) => {
		store('day-snapshots', copy());
		await openApp();
		server.mockImplementation(async () => answer());
		expect(await refreshSnapshot('e1')).toBeNull();
		expect(copies()).toHaveLength(1);
	});

	it('is not undone by a copy that was on its way', async () => {
		const { rerender } = await openApp();
		let come!: (response: Response) => void;
		server.mockImplementationOnce(() => new Promise((resolve) => (come = resolve)));
		const reading = refreshSnapshot('e1');
		await rerender({ data: layoutData(camille, []) as never });
		come(Response.json(copy()));
		expect(await reading).toBeNull();
		expect(copies()).toEqual([]);
	});
});

describe('two people on the same phone', () => {
	it.each([
		['somebody else finds nothing of the copy', sofiane, null],
		['who took it finds it', camille, copy()]
	])('%s, although the page reads it as soon as it is drawn', async (_who, user, found) => {
		store('day-snapshots', copy());
		let read: unknown = 'nothing yet';
		const eventPage = createRawSnippet(() => ({
			render: () => '<p>La liste des invités</p>',
			setup: () => void getSnapshot('e1').then((copy) => (read = copy))
		}));
		render(StaffLayout, { data: layoutData(user) as never, children: eventPage });
		await seconds(0);
		expect(read).toEqual(found);
		expect(copies()).toHaveLength(found ? 1 : 0);
		arrivalsStay();
	});

	it('does not get in this page the copy that another tab has the right to', async () => {
		await openApp();
		server.mockResolvedValue(Response.json(copy({ account: 'u2' })));
		expect(await refreshSnapshot('e1')).toBeNull();
		expect(copies()).toEqual([]);
	});
});

describe('the scanner without a network', () => {
	async function scan() {
		vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } });
		vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
		render(WithToasts, { component: Scanner as never, eventId: 'e1' });
		await fireEvent.input(screen.getByPlaceholderText(/^Simuler un scan/), { target: { value: 'jeton' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Simuler' }));
	}
	const withTicket = async (changes: object = {}) =>
		copy({ seatings: [{ id: 's1', startTime: '2026-12-26T19:00:00Z', parties: [{ ...party, tokenHash: await sha256Hex('jeton') }] }], ...changes });

	it('says that a diet was declared, and who knows it', async () => {
		noNetwork();
		store('day-snapshots', await withTicket());
		await openApp();
		await scan();
		await vi.waitFor(() => expect(screen.getByText('Greta Olsen')).toBeInTheDocument());
		expect(screen.getByText('Régime déclaré : voir la cuisine.')).toBeInTheDocument();
	});

	it('does not send to the kitchen when the network is there', () => {
		render(WithToasts, { component: ScanResult as never, eventId: 'e1', party, onDone() {}, onDismiss() {} });
		expect(screen.getByText('Régime déclaré')).toBeInTheDocument();
	});

	it('reads nothing of a Day that is over, and erases it', async () => {
		noNetwork();
		store('day-snapshots', await withTicket());
		await openApp();
		vi.setSystemTime(new Date(PARIS));
		await scan();
		await vi.waitFor(() =>
			expect(screen.getByText('Pas de réseau : ce billet n’a pas pu être vérifié.')).toBeInTheDocument()
		);
		expect(copies()).toEqual([]);
		arrivalsStay();
	});
});

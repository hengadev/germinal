/**
 * The arrivals recorded at the door without a network: they reach the server from any page,
 * under the name of whoever recorded them, or someone is told.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartyAdmit from '../../src/lib/components/staff/arrivees/PartyAdmit.svelte';
import { queueState, refreshQueueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { pendingArrivalsFor, settleSentArrivals } from '../../src/lib/staff/offline/pending-arrivals.svelte.ts';
import type { ArrivalEntry } from '../../src/lib/staff/offline/replay.ts';
import { signingOut, staySignedIn } from '../../src/lib/staff/offline/sign-out.svelte.ts';
import { getSnapshot, openCopyFor, refreshSnapshot } from '../../src/lib/staff/offline/snapshot-store.ts';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import ChangePassword from '../../src/routes/(staff)/staff/change-password/+page.svelte';
import { newPhone, phone, store, stored } from '../fixtures/phone-storage.ts';
import { accept, answerWith } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { page } from './app-state.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => {} }));

const NOW = new Date('2026-12-26T21:00:00Z');
const camille = { id: 'u1', firstName: 'Camille' };
const sofiane = { id: 'u2', firstName: 'Sofiane' };
const arrival = (clientId: string, changes: Partial<ArrivalEntry> = {}): ArrivalEntry => ({
	clientId,
	eventId: 'e1',
	reservationId: `r${clientId}`,
	guestName: 'Greta Olsen',
	guests: 2,
	method: 'manual',
	queuedAt: `2026-12-26T20:0${clientId}:00.000Z`,
	account: camille,
	...changes
});

const server = vi.fn<typeof fetch>();
type Answer = () => Response | Promise<Response>;
const recorded: Answer = () => Response.json({ type: 'success', status: 200, data: { arrived: 2 } });
const refused: Answer = () => Response.json({ type: 'failure', status: 422, data: { error: 'Il ne reste que 1 personne attendue.' } });
const noNetwork: Answer = () => Promise.reject(new TypeError('Failed to fetch'));
const silence: Answer = () => new Promise(() => {});
/** The server answers `sending` to an arrival, and `ping` to whoever asks whether it is there. */
function answers(sending: Answer | ((id: string) => Response | Promise<Response>), ping: Answer = () => new Response(null, { status: 204 })) {
	server.mockImplementation((url, init) => {
		if (!String(url).includes('?/')) return Promise.resolve(ping());
		return new Promise((resolve, reject) => {
			init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
			Promise.resolve(sending((init!.body as URLSearchParams).get('clientId')!)).then(resolve, reject);
		});
	});
}
/** What was sent, in order. */
const sent = () =>
	server.mock.calls
		.filter(([url]) => String(url).includes('?/'))
		.map(([url, init]) => ({ url: String(url), ...Object.fromEntries(init!.body as URLSearchParams) }) as Record<string, string>);
const waiting = () => stored<ArrivalEntry>('arrival-queue').map((entry) => entry.clientId).sort();
const refusals = () => stored<ArrivalEntry>('arrival-conflicts').map((entry) => entry.clientId).sort();

const doorDays = [{ eventId: 'e1', day: '2026-12-26' }];
function drawLayout(user: object = camille) {
	const { container } = render(StaffLayout, {
		data: {
			user: { email: 'someone@example.com', role: 'staff', ...user },
			scanTargets: [],
			doorDays,
			headerActions: { invite: [], closeBookings: [], walkIn: [] },
		} as never,
		children: createRawSnippet(() => ({ render: () => '<p>Mes tâches</p>' })),
	});
	// The sidebar of a computer says it too: here the phone.
	const header = within(container.querySelector<HTMLElement>('header')!);
	return { said: () => header.getByRole('status').textContent!.replace(/\s+/g, ' ').trim() };
}
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	vi.stubGlobal('fetch', server);
	newPhone();
	answers(recorded);
	Object.assign(onlineState, { online: true, copyTakenAt: null });
});
afterEach(async () => {
	cleanup();
	// A sending without an answer is given up: the next one waits for it.
	await seconds(20);
	// What a test has left on the phone, or in memory because it was full, is not for the next one.
	phone.full = phone.closed = false;
	await refreshQueueState();
	phone.stores.clear();
	await refreshQueueState();
	settleSentArrivals();
	Object.assign(queueState, { sending: false, verifying: false });
	staySignedIn();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	page.params = {};
});

describe('the arrivals that wait', () => {
	it('leave from any page, for every event, oldest first, then the page is read again', async () => {
		store('arrival-queue', arrival('2', { eventId: 'e2', method: 'scan' }), arrival('1'));
		const { said } = drawLayout();
		await seconds(1);

		expect(sent()).toEqual([
			{ url: '/staff/events/e1?/checkIn', reservationId: 'r1', guests: '2', clientId: '1', account: 'u1', waited: String(59 * 60_000) },
			{ url: '/staff/events/e2?/scanCheckIn', reservationId: 'r2', guests: '2', clientId: '2', account: 'u1', waited: String(58 * 60_000) },
		]);
		expect(waiting()).toEqual([]);
		expect(refreshAll).toHaveBeenCalledOnce();
		expect(said()).toBe('');
	});

	it('leave as soon as the network is back, and the line counts them until then', async () => {
		store('arrival-queue', arrival('1'));
		answers(noNetwork, noNetwork);
		const { said } = drawLayout();
		await seconds(1);
		expect(said()).toBe('Hors ligne · 1 arrivée en attente');

		answers(recorded);
		await seconds(10);
		expect(waiting()).toEqual([]);
		expect(said()).toBe('');
	});

	it('say how long they have waited: a clock put back since counts for nothing', async () => {
		store('arrival-queue', arrival('1', { queuedAt: '2026-12-27T03:00:00.000Z' }));
		drawLayout();
		await seconds(1);
		expect(sent()[0].waited).toBe('0');
	});

	it.each<[string, Answer]>([
		['the session has ended', () => Response.json({ type: 'redirect', status: 303, location: '/login' })],
		['another tab has signed somebody else in', () => Response.json({ type: 'failure', status: 409, data: { otherAccount: true, error: '…' } })],
		['the server breaks', () => Response.json({ type: 'error', error: { message: 'Internal Error' } }, { status: 500 })],
		['a proxy answers with a page', () => new Response('<h1>Bad Gateway</h1>', { status: 502 })],
		['a proxy answers with something of its own', () => Response.json({ message: 'no upstream' }, { status: 503 })],
		['nothing answers', noNetwork],
		['the answer never comes', silence],
	])('stay on the phone when %s', async (_what, answer) => {
		store('arrival-queue', arrival('1'));
		answers(answer);
		const { said } = drawLayout();
		await seconds(100);
		expect(waiting()).toEqual(['1']);
		expect(refusals()).toEqual([]);
		expect(said()).toMatch(/1 arrivée en attente|Envoi…/);
	});

	it('do not hold back the others when the server breaks on one, which goes again', async () => {
		store('arrival-queue', arrival('1'), arrival('2'));
		answers((id: string) => (id === '1' ? Response.json({ type: 'error', error: {} }, { status: 500 }) : recorded()));
		drawLayout();
		await seconds(1);
		expect(waiting()).toEqual(['1']);

		answers(recorded);
		await seconds(30);
		expect(waiting()).toEqual([]);
	});

	it('are for someone to check when their event is no longer one of this person', async () => {
		store('arrival-queue', arrival('1'));
		answers(() => Response.json({ type: 'error', error: { message: 'Aucune affectation sur cet événement' } }, { status: 403 }));
		drawLayout();
		await seconds(1);
		expect(waiting()).toEqual([]);
		expect(stored('arrival-conflicts')).toEqual([{ ...arrival('1'), error: 'Aucune affectation sur cet événement' }]);
	});

	it('leave one replay at a time, whatever the number of tabs', async () => {
		let busy = 0, most = 0;
		let turn = Promise.resolve();
		vi.stubGlobal('navigator', {
			onLine: true,
			// One queue for the whole phone.
			locks: { request: (_name: string, run: () => Promise<unknown>) => {
				const mine = turn.then(async () => {
					most = Math.max(most, ++busy);
					try { return await run(); } finally { busy--; }
				});
				turn = mine.then(() => {}, () => {});
				return mine;
			} },
		});
		store('arrival-queue', arrival('1'));
		drawLayout();
		drawLayout();
		await seconds(1);
		expect(most).toBe(1);
		expect(sent()).toHaveLength(1);
	});

	it('count on the cards until the page that counts them has been read', async () => {
		store('arrival-queue', arrival('1'));
		answers(noNetwork, noNetwork);
		drawLayout();
		await seconds(1);
		expect(pendingArrivalsFor('r1')).toBe(2);

		answers(recorded);
		await seconds(10);
		expect(pendingArrivalsFor('r1')).toBe(2);
		settleSentArrivals();
		expect(pendingArrivalsFor('r1')).toBe(0);
	});
});

describe('the account of an arrival', () => {
	it('holds it back while somebody else is signed in, and the line says whose it is', async () => {
		store('arrival-queue', arrival('1', { account: sofiane }), arrival('2', { account: sofiane }));
		const { said } = drawLayout(camille);
		await seconds(40);
		expect(sent()).toEqual([]);
		expect(said()).toBe('2 arrivées de Sofiane en attente');
		cleanup();

		drawLayout(sofiane);
		await seconds(1);
		expect(sent().map(({ clientId, account }) => [clientId, account])).toEqual([['1', 'u2'], ['2', 'u2']]);
		expect(waiting()).toEqual([]);
	});

	it('is unknown of those that an earlier version has kept: they leave with whoever is there', async () => {
		store('arrival-queue', arrival('1', { account: undefined }));
		drawLayout(sofiane);
		await seconds(1);
		expect(sent()[0]).not.toHaveProperty('account');
		expect(waiting()).toEqual([]);
	});

	it.each([
		[[{ id: 'u3', firstName: 'Alma' }], '1 arrivée d’Alma en attente'],
		[[{ id: 'u3', firstName: 'Yasmine' }], '1 arrivée de Yasmine en attente'],
		[[{ id: 'u3', firstName: 'Alma' }, sofiane], '2 arrivées d’autres personnes en attente'],
	])('is said in French', async (accounts, line) => {
		store('arrival-queue', ...accounts.map((account, i) => arrival(String(i), { account })));
		const { said } = drawLayout();
		await seconds(1);
		expect(said()).toBe(line);
	});
});

describe('« Faire entrer » from the card', () => {
	const party = { id: 'r1', guestName: 'Greta Olsen', quantity: 4, arrived: 0 };
	const admit = async () => {
		page.params = { id: 'e1' };
		render(WithToasts, { component: PartyAdmit as never, party, expected: 4, onadmitted: () => {} });
		await fireEvent.click(screen.getByRole('button', { name: /^Faire entrer/ }));
		await fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
		await seconds(0);
	};
	const copy = (arrived: number) => ({
		eventId: 'e1', account: 'u1', day: '2026-12-26', endsAt: '2026-12-27T05:00:00Z', takenAt: '2026-12-26T20:00:00Z', timeZone: 'Europe/Paris',
		seatings: [{ id: 's1', startTime: '2026-12-26T19:00:00Z', parties: [{ ...party, arrived, enteredAt: null, tokenHash: 'h' }] }],
	});
	const inTheCopy = () => stored<ReturnType<typeof copy>>('day-snapshots')[0].seatings[0].parties[0];

	it('keeps the id and the first name of the account, never its email', async () => {
		onlineState.online = false;
		answers(noNetwork, noNetwork);
		drawLayout();
		await seconds(0);
		await admit();
		expect(stored('arrival-queue')).toEqual([
			{ clientId: expect.any(String), eventId: 'e1', reservationId: 'r1', guestName: 'Greta Olsen', guests: 4, method: 'manual', queuedAt: NOW.toISOString(), account: camille },
		]);
		expect(toastsShown()).toEqual([]);
	});

	it.each(['full', 'closed'] as const)('counts and leaves all the same when the storage of the phone is %s, and says what it hangs on', async (broken) => {
		phone[broken] = true;
		onlineState.online = false;
		answers(noNetwork, noNetwork);
		const { said } = drawLayout();
		await admit();
		expect(waiting()).toEqual([]);
		expect(said()).toContain('1 arrivée en attente');
		expect(toastsShown()).toEqual(['Ne fermez pas l’app avant son envoi.']);

		answers(recorded);
		await seconds(10);
		expect(sent()).toHaveLength(1);
		expect(said()).toBe('');
	});

	it('is in the phone’s copy at once, with a network too', async () => {
		store('day-snapshots', copy(0));
		answerWith({ type: 'success', status: 200, location: '/', data: { arrived: 4 } });
		await admit();
		expect(inTheCopy()).toMatchObject({ arrived: 4, enteredAt: '22\u00a0h\u00a000' });
		accept('');
	});

	it('keeps with it the clock of its Event, which the phone learns from the copy of the Day', async () => {
		onlineState.online = false;
		answers(noNetwork, noNetwork);
		await openCopyFor('u1', [{ eventId: 'london', day: '2026-12-26' }]);
		store('day-snapshots', { ...copy(0), eventId: 'london', timeZone: 'Europe/London' });
		await getSnapshot('london');
		page.params = { id: 'london' };
		render(WithToasts, { component: PartyAdmit as never, party, expected: 4, onadmitted: () => {} });
		await fireEvent.click(screen.getByRole('button', { name: /^Faire entrer/ }));
		await fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
		await seconds(0);
		expect(stored('arrival-queue')).toMatchObject([{ eventId: 'london', timeZone: 'Europe/London' }]);
	});

	it('is not lost by a copy that was on its way: it is asked for again', async () => {
		answerWith({ type: 'success', status: 200, location: '/', data: { arrived: 4 } });
		let come!: (response: Response) => void;
		server.mockImplementationOnce(() => new Promise((resolve) => (come = resolve)));
		server.mockImplementation(async () => Response.json(copy(4)));
		void openCopyFor('u1', doorDays);
		const reading = refreshSnapshot('e1');
		await admit();
		come(Response.json(copy(0)));
		await reading;
		expect(server).toHaveBeenCalledTimes(2);
		expect(inTheCopy().arrived).toBe(4);
		accept('');
	});
});

describe('« À vérifier »', () => {
	const press = async (name: string) => {
		await fireEvent.click(within(screen.getByRole('dialog', { name: 'Arrivées à vérifier' })).getByRole('button', { name }));
		await seconds(1);
	};
	async function open() {
		store('arrival-conflicts', { ...arrival('1'), error: 'Cette réservation n’est pas confirmée.' });
		drawLayout();
		await seconds(1);
		flushSync(() => (queueState.verifying = true));
	}

	it('« Renvoyer » sends the same arrival, with its id and its hour', async () => {
		await open();
		await press('Renvoyer');
		expect(sent()).toEqual([expect.objectContaining({ clientId: '1', account: 'u1', waited: String(59 * 60_000 + 1000) })]);
		expect(refusals()).toEqual([]);
		expect(waiting()).toEqual([]);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('refused again, it stays with the new reason', async () => {
		answers(refused);
		await open();
		await press('Renvoyer');
		expect(refusals()).toEqual(['1']);
		expect(within(screen.getByRole('dialog')).getByText('Il ne reste que 1 personne attendue.')).toBeInTheDocument();
	});

	it('without an answer, it waits with the others and leaves with them', async () => {
		answers(noNetwork, noNetwork);
		await open();
		await press('Renvoyer');
		expect(waiting()).toEqual(['1']);
		expect(refusals()).toEqual([]);

		answers(recorded);
		await seconds(10);
		expect(waiting()).toEqual([]);
	});

	it('« Vu » takes it off the phone', async () => {
		await open();
		await press('Vu');
		expect(refusals()).toEqual([]);
		expect(sent()).toEqual([]);
	});

	it('shows nothing of another account', async () => {
		store('arrival-conflicts', { ...arrival('1', { account: sofiane }), error: '…' });
		const { said } = drawLayout();
		await seconds(1);
		expect(said()).toBe('');
		expect(refusals()).toEqual(['1']);
	});
});

const menu = async () => {
	await fireEvent.keyDown(within(screen.getByRole('banner')).getByRole('button', { name: 'Menu' }), { key: 'Enter' });
	await seconds(0.1);
	// The sidebar says the same: here the entry of the menu.
	await fireEvent.click(screen.getByText('Se déconnecter', { selector: '[role="menuitem"]' }));
};
const sideBar = () => fireEvent.submit(screen.getByRole('button', { name: 'Se déconnecter' }).closest('form')!);
const passwordPage = async () => {
	const { container } = render(WithToasts, { component: ChangePassword as never, data: { user: { email: 'someone@example.com' } }, form: null });
	await fireEvent.submit(container.querySelector('form[action="/logout"]')!);
};

describe.each([['the menu ⋮', menu], ['the menu of a computer', sideBar], ['the page of the password', passwordPage]])('signing out from %s', (_name, signOut) => {
	const left = vi.fn();
	const question = () => screen.queryByRole('dialog', { name: 'Se déconnecter' });
	const press = async (name: string) => {
		await fireEvent.click(within(question()!).getByRole('button', { name }));
		await seconds(1);
	};
	/** Two arrivals wait, without a network, on a phone that has a copy of the Day. */
	async function twoWaiting() {
		store('arrival-queue', arrival('1'), arrival('2'), arrival('3', { account: sofiane }));
		store('day-snapshots', { eventId: 'e1', account: 'u1', day: '2026-12-26', endsAt: '2026-12-27T05:00:00Z', seatings: [] });
		answers(noNetwork, noNetwork);
		drawLayout();
		await seconds(1);
	}
	beforeEach(() => {
		vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(left);
		vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(left);
	});

	it('sends them first, then leaves with nothing of this person on the phone', async () => {
		await twoWaiting();
		answers(recorded);
		await signOut();
		await seconds(1);
		expect(sent().slice(-2).map(({ clientId }) => clientId)).toEqual(['1', '2']);
		expect(question()).toBeNull();
		expect(left).toHaveBeenCalledOnce();
		expect(waiting()).toEqual(['3']);
		expect(stored('day-snapshots')).toEqual([]);
	});

	it('asks when they cannot leave, and « Rester connecté·e » keeps them', async () => {
		await twoWaiting();
		await signOut();
		await seconds(1);
		expect(question()).toHaveTextContent('2 arrivées n’ont pas été envoyées et seront perdues.');
		await press('Rester connecté·e');
		expect(question()).toBeNull();
		expect(left).not.toHaveBeenCalled();
		expect(waiting()).toEqual(['1', '2', '3']);
		expect(stored('day-snapshots')).toHaveLength(1);
	});

	it('« Se déconnecter quand même » loses them, and only them', async () => {
		await twoWaiting();
		answers(noNetwork);
		await signOut();
		await seconds(1);
		await press('Se déconnecter quand même');
		expect(left).toHaveBeenCalledOnce();
		expect(waiting()).toEqual(['3']);
		expect(stored('day-snapshots')).toEqual([]);
	});

	it('keeps nothing of a copy that comes once the phone has been emptied', async () => {
		drawLayout();
		await seconds(1);
		let come!: (response: Response) => void;
		server.mockImplementationOnce(() => new Promise((resolve) => (come = resolve)));
		const reading = refreshSnapshot('e1');
		await signOut();
		await seconds(1);
		expect(left).toHaveBeenCalledOnce();
		come(Response.json({ account: 'u1', day: '2026-12-26', endsAt: '2026-12-27T05:00:00Z', seatings: [] }));
		await reading;
		expect(stored('day-snapshots')).toEqual([]);
	});

	it('loses nothing when the server is not there to end the session, and says so', async () => {
		await twoWaiting();
		await signOut();
		await seconds(1);
		await press('Se déconnecter quand même');
		expect(within(question()!).getByRole('alert')).toHaveTextContent('Pas de réseau. Réessayez dans un instant.');
		expect(left).not.toHaveBeenCalled();
		expect(waiting()).toEqual(['1', '2', '3']);
	});

	it('does not wait more than five seconds for a slow network', async () => {
		await twoWaiting();
		answers(silence, silence);
		await signOut();
		await seconds(4);
		expect(question()).toBeNull();
		await seconds(1.5);
		expect(question()).toBeVisible();
		expect(waiting()).toEqual(['1', '2', '3']);
	});

	it('stays, and shows what the server has refused at the last moment', async () => {
		await twoWaiting();
		answers((id: string) => (id === '2' ? refused() : recorded()));
		await signOut();
		await seconds(1);
		expect(left).not.toHaveBeenCalled();
		expect(within(screen.getByRole('dialog', { name: 'Arrivées à vérifier' })).getByText('Il ne reste que 1 personne attendue.')).toBeInTheDocument();
		expect(refusals()).toEqual(['2']);
	});

	it('asks nothing for the arrivals of somebody else, which stay', async () => {
		store('arrival-queue', arrival('3', { account: sofiane }));
		drawLayout();
		await signOut();
		await seconds(1);
		expect(signingOut.lost).toBe(0);
		expect(left).toHaveBeenCalledOnce();
		expect(waiting()).toEqual(['3']);
	});
});

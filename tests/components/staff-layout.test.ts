/**
 * The staff app without a network, as it is held at the door: the page on screen stays,
 * with the guest list, whatever is tapped, and the app says why nothing came.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import { closeInviteForm, inviteForm } from '../../src/lib/components/staff/event-menu/invite-form.svelte.ts';
import { queueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { newPhone, store } from '../fixtures/phone-storage.ts';
import { goto, leaveFor, preloadData, refreshAll } from './app-navigation.ts';
import { page } from './app-state.ts';

/** What reads the tickets. Not a spy: it would hide a failure that nobody catches. */
const reader = vi.hoisted(() => ({ asked: 0, comes: true }));
vi.mock('#lib/staff/ticket-reader.ts', () => ({
	ticketReader: async () => {
		reader.asked++;
		if (!reader.comes) throw new Error('Failed to fetch');
	}
}));

const server = vi.fn<typeof fetch>();
const noNetwork = () => server.mockRejectedValue(new TypeError('Failed to fetch'));
const network = () => server.mockImplementation(async () => new Response(null, { status: 204 }));
/** A page whose data does not come, for lack of a network or because the server fails. */
const pageFails = () => preloadData.mockResolvedValue({ type: 'error' });

type Events = { eventId: string; title: string }[];
function drawLayout({ invite = [], scan = [] }: { invite?: Events; scan?: Events } = {}) {
	const { container } = render(StaffLayout, {
		data: {
			user: { email: 'camille@example.com', role: 'staff' },
			scanTargets: scan,
			doorDays: [],
			headerActions: { invite, closeBookings: [], walkIn: [] },
		} as never,
		children: createRawSnippet(() => ({ render: () => '<p>La liste des invités</p>' })),
	});
	return within(container);
}
/** The top of the phone. The sidebar of a computer has the same buttons, and the same state of the network. */
const header = (app: ReturnType<typeof within>) => within(app.getByRole('banner'));
/** Long enough for what should not happen to have happened. */
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 20));
/** What the messages at the bottom of the phone say. */
const messages = (app: ReturnType<typeof within>) => app.queryAllByText('Réessayez dans un instant.').length;
/** What stands under the name of the app. */
const state = (app: ReturnType<typeof within>) => header(app).getByRole('status').textContent!.trim();

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	// The browser of the tests moves nothing: a message that leaves is gone at once.
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	vi.stubGlobal('fetch', server);
	network();
	preloadData.mockResolvedValue({ type: 'loaded' });
	onlineState.online = true;
	Object.assign(onlineState, { copyTakenAt: null, copyTimeZone: null });
	newPhone();
	Object.assign(queueState, { pending: 0, others: { count: 0, names: [] }, sending: false, conflicts: [], verifying: false });
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('a link', () => {
	it('opens its page once the page is ready: until then, the one on screen stays', async () => {
		let come!: (page: { type: string }) => void;
		preloadData.mockReturnValue(new Promise((resolve) => (come = resolve)));
		drawLayout();

		expect(leaveFor('/staff/taches')).toBe(false);
		expect(preloadData).toHaveBeenCalledWith('http://localhost:3000/staff/taches');
		await Promise.resolve();
		expect(goto).not.toHaveBeenCalled();

		come({ type: 'loaded' });
		await waitFor(() => expect(goto).toHaveBeenCalledWith('http://localhost:3000/staff/taches', { replace: false }));
	});

	it('opens nothing without a network, and says it once, however many taps', async () => {
		noNetwork();
		pageFails();
		const app = drawLayout();

		leaveFor('/staff/taches');
		await waitFor(() => expect(messages(app)).toBe(1));
		expect(app.getByText('Pas de réseau')).toBeInTheDocument();
		expect(state(app)).toBe('Hors ligne');

		leaveFor('/staff/taches');
		leaveFor('/staff/change-password');
		await waitFor(() => expect(server).toHaveBeenCalledTimes(2));
		await vi.waitFor(() => expect(messages(app)).toBe(1));
		expect(goto).not.toHaveBeenCalled();
		expect(app.getByText('La liste des invités')).toBeInTheDocument();
	});

	it('opens a page that the server fails to draw: that page says why', async () => {
		pageFails();
		const app = drawLayout();
		leaveFor('/staff/taches');

		await waitFor(() => expect(goto).toHaveBeenCalled());
		expect(messages(app)).toBe(0);
		expect(state(app)).toBe('');
	});

	it('to the page on screen does not add a step to Back', async () => {
		drawLayout();
		leaveFor(location.pathname);
		await waitFor(() => expect(goto).toHaveBeenCalledWith(location.href, { replace: true }));
	});

	it('to another site is not held back', () => {
		drawLayout();
		expect(leaveFor('https://example.com/')).toBe(true);
		expect(preloadData).not.toHaveBeenCalled();
	});

	it('gives way to the one tapped after it', async () => {
		let slow!: (page: { type: string }) => void;
		preloadData.mockReturnValueOnce(new Promise((resolve) => (slow = resolve)));
		drawLayout();
		leaveFor('/staff/taches');
		leaveFor('/staff/change-password');
		await waitFor(() => expect(goto).toHaveBeenCalledOnce());

		slow({ type: 'loaded' });
		await aMoment();
		expect(goto.mock.calls.map(([href]) => href)).toEqual(['http://localhost:3000/staff/change-password']);
	});
});

describe('Back', () => {
	/** What SvelteKit does of a Back that is not let through: it returns to the page on screen. */
	const back = () => {
		const through = leaveFor('/staff/events/e1', 'popstate');
		if (!through) dispatchEvent(new PopStateEvent('popstate'));
		return through;
	};
	const go = () => vi.spyOn(history, 'go').mockImplementation(() => {});

	it('goes back once the server has answered', async () => {
		const went = go();
		drawLayout();
		expect(back()).toBe(false);
		await waitFor(() => expect(went).toHaveBeenCalledExactlyOnceWith(-1));
		expect(back()).toBe(true);

		// The next one asks again.
		expect(back()).toBe(false);
		await waitFor(() => expect(went).toHaveBeenCalledTimes(2));
		expect(back()).toBe(true);
	});

	it('waits for SvelteKit to be back on the page on screen before it goes', async () => {
		const went = go();
		drawLayout();
		leaveFor('/staff/events/e1', 'popstate');
		await aMoment();
		expect(went).not.toHaveBeenCalled();

		dispatchEvent(new PopStateEvent('popstate'));
		await waitFor(() => expect(went).toHaveBeenCalledOnce());
		expect(back()).toBe(true);
	});

	it('pressed twice before the answer, goes back once', async () => {
		const went = go();
		drawLayout();
		back();
		back();
		await waitFor(() => expect(went).toHaveBeenCalled());
		await aMoment();
		expect(went).toHaveBeenCalledOnce();
		expect(back()).toBe(true);
	});

	it('keeps the page on screen without a network, and says why', async () => {
		noNetwork();
		const went = go();
		const app = drawLayout();
		expect(back()).toBe(false);

		await waitFor(() => expect(messages(app)).toBe(1));
		expect(went).not.toHaveBeenCalled();
		// Nothing is let through later either.
		expect(back()).toBe(false);
	});
});

describe('the return of the network', () => {
	it('is asked for every ten seconds, then the page is read again', async () => {
		vi.useFakeTimers();
		noNetwork();
		const app = drawLayout();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(server).not.toHaveBeenCalled();

		flushSync(() => (onlineState.online = false));
		await vi.advanceTimersByTimeAsync(21_000);
		expect(server.mock.calls).toEqual([
			// Neither from a copy, nor without an end.
			['/staff/ping', { cache: 'no-store', signal: expect.any(AbortSignal) }],
			['/staff/ping', { cache: 'no-store', signal: expect.any(AbortSignal) }],
		]);
		expect(state(app)).toBe('Hors ligne');
		expect(refreshAll).not.toHaveBeenCalled();
		// Nobody has tapped anything: nothing to say.
		expect(messages(app)).toBe(0);

		network();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(state(app)).toBe('');
		expect(refreshAll).toHaveBeenCalledOnce();

		server.mockClear();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(server).not.toHaveBeenCalled();
	});

	it('leaves the page to the arrivals to send: read before they have left, it would count them twice', async () => {
		let answer!: (response: Response) => void;
		drawLayout();
		await aMoment();
		flushSync(() => (onlineState.online = false));
		store('arrival-queue', { clientId: 'c1', eventId: 'e1', reservationId: 'r1', guestName: null, guests: 2, method: 'scan', queuedAt: '2026-12-26T19:00:00Z' });
		server.mockImplementation((url) => (String(url).includes('?/') ? new Promise((resolve) => (answer = resolve)) : Promise.resolve(new Response(null, { status: 204 }))));
		flushSync(() => (onlineState.online = true));
		await aMoment();
		expect(refreshAll).not.toHaveBeenCalled();

		answer(Response.json({ type: 'success', status: 200, data: { arrived: 2 } }));
		await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());
	});

	it('is not believed from an answer that is not the app’s, a proxy’s for instance', async () => {
		vi.useFakeTimers();
		server.mockImplementation(async () => new Response('Bad Gateway', { status: 502 }));
		const app = drawLayout();
		flushSync(() => (onlineState.online = false));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(state(app)).toBe('Hors ligne');
		expect(refreshAll).not.toHaveBeenCalled();
	});
});

describe('what reads the tickets', () => {
	const mayScan = [{ eventId: 'e1', title: 'Table d’hiver' }];
	beforeEach(() => Object.assign(reader, { asked: 0, comes: true }));

	it('is loaded with the app, for someone who may scan today', () => {
		drawLayout({ scan: mayScan });
		expect(reader.asked).toBe(1);
	});

	it('is asked for again once the network is back, if it did not come', async () => {
		reader.comes = false;
		drawLayout({ scan: mayScan });
		await aMoment();
		flushSync(() => (onlineState.online = false));
		expect(reader.asked).toBe(1);
		flushSync(() => (onlineState.online = true));
		expect(reader.asked).toBe(2);
	});

	it('is not downloaded by the others', () => {
		drawLayout();
		expect(reader.asked).toBe(0);
	});
});

describe('what stands under the name of the app', () => {
	it.each([
		['nothing, while all is well', {}, {}, ''],
		['the age of the phone’s copy', { online: false, copyTakenAt: '2026-12-26T13:36:00Z' }, {}, 'Hors ligne · copie de 14 h 36'],
		['the age of a copy of an Event in London, on its clock', { online: false, copyTakenAt: '2026-12-26T13:36:00Z', copyTimeZone: 'Europe/London' }, {}, 'Hors ligne · copie de 13 h 36'],
		['the arrivals that wait', { online: false, copyTakenAt: '2026-12-26T13:36:00Z' }, { pending: 2 }, 'Hors ligne · 2 arrivées en attente'],
		['one that waits although the network is there', {}, { pending: 1 }, '1 arrivée en attente'],
		['those of somebody else after them', {}, { pending: 1, others: { count: 2, names: ['Sofiane'] } }, '1 arrivée en attente, 2 arrivées de Sofiane en attente'],
		['that they leave', {}, { pending: 2, sending: true }, 'Envoi…'],
	])('%s', async (_what, online, queue, shown) => {
		const app = drawLayout();
		await aMoment();
		flushSync(() => {
			Object.assign(onlineState, online);
			Object.assign(queueState, queue);
		});
		expect(state(app).replaceAll('\u00a0', ' ')).toBe(shown);
	});

	it('opens the arrivals that the server has refused', async () => {
		const app = drawLayout();
		await aMoment();
		flushSync(() => {
			queueState.conflicts = [
				{ clientId: 'c1', eventId: 'e1', reservationId: 'r1', guestName: 'Greta Olsen', guests: 2, method: 'manual', queuedAt: '2026-12-26T19:00:00Z', error: 'Cette réservation n’est pas confirmée.' },
				{ clientId: 'c2', eventId: 'e2', reservationId: 'r2', guestName: 'Paul Martin', guests: 3, method: 'scan', queuedAt: '2026-12-26T19:00:00Z', timeZone: 'Europe/London', error: 'Il ne reste que 1 personne attendue.' },
			];
		});
		await fireEvent.click(header(app).getByRole('button', { name: /2\sà vérifier/ }));
		expect(await screen.findByText('Greta Olsen')).toBeInTheDocument();
		expect(screen.getByText('Cette réservation n’est pas confirmée.')).toBeInTheDocument();
		// Each on the clock of its Event; kept without one, by an earlier version: Paris.
		expect(screen.getByText('2 personnes à 20 h 00, à la main')).toBeInTheDocument();
		expect(screen.getByText('3 personnes à 19 h 00, par scan')).toBeInTheDocument();
	});
});

describe('« Nouvelle invitation (offerte) », from another page', () => {
	const invitation = async () => {
		const app = drawLayout({ invite: [{ eventId: 'e1', title: 'Table d’hiver' }] });
		await fireEvent.click(header(app).getByRole('button', { name: 'Nouvelle invitation (offerte)' }));
		return app;
	};
	afterEach(closeInviteForm);

	it('opens its sheet on the page of the event', async () => {
		await invitation();
		await waitFor(() => expect(inviteForm.open).toBe(true));
		expect(goto).toHaveBeenCalledWith('/staff/events/e1', { replace: false });
	});

	it('opens nothing without a network', async () => {
		noNetwork();
		pageFails();
		const app = await invitation();
		await waitFor(() => expect(messages(app)).toBe(1));
		await aMoment();
		expect(inviteForm.open).toBe(false);
		expect(goto).not.toHaveBeenCalled();
	});
});

describe('the menu of the app', () => {
	const choose = async (app: ReturnType<typeof within>, name: string) => {
		await fireEvent.keyDown(header(app).getByRole('button', { name: 'Menu' }), { key: 'Enter' });
		await fireEvent.click(await screen.findByRole('menuitem', { name }));
	};

	it('« Actualiser » reads the page again, or says that there is no network', async () => {
		const app = drawLayout();
		await choose(app, 'Actualiser');
		await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());

		noNetwork();
		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		await choose(app, 'Actualiser');
		await waitFor(() => expect(messages(app)).toBe(1));
		expect(refreshAll).toHaveBeenCalledOnce();
	});

	it('« Se déconnecter » waits for a network, and says so', async () => {
		noNetwork();
		const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(() => {});
		const app = drawLayout();
		await choose(app, 'Se déconnecter');
		await waitFor(() => expect(messages(app)).toBe(1));
		expect(submit).not.toHaveBeenCalled();

		network();
		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		await choose(app, 'Se déconnecter');
		await waitFor(() => expect(submit).toHaveBeenCalledOnce());
	});
});

describe('signing out', () => {
	const signOut = () => fireEvent.submit(screen.getByRole('button', { name: 'Se déconnecter' }).closest('form')!);

	it('waits for the network, without which the session would stay open', async () => {
		noNetwork();
		const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
		const app = drawLayout();
		await signOut();

		await waitFor(() => expect(messages(app)).toBe(1));
		expect(submit).not.toHaveBeenCalled();
	});
});

describe('the wheel over a field', () => {
	it('takes the cursor out of a number field, so that the page scrolls and the number stays', () => {
		drawLayout();
		const number = Object.assign(document.createElement('input'), { type: 'number', value: '72' });
		const text = Object.assign(document.createElement('input'), { type: 'text' });
		// Anywhere in the document: a sheet or a window is drawn outside the layout.
		document.body.append(number, text);

		text.focus();
		fireEvent.wheel(text, { deltaY: 100 });
		expect(document.activeElement).toBe(text);

		number.focus();
		fireEvent.wheel(number, { deltaY: 100 });
		expect(document.activeElement).not.toBe(number);
		expect(number.value).toBe('72');
		number.remove();
		text.remove();
	});
});

describe('« Espace Admin »', () => {
	const ADMIN_APP = 'https://admin.germinalstudio.co/admin';
	const assign = vi.fn();
	beforeEach(() => {
		assign.mockClear();
		vi.stubGlobal('location', { href: 'http://localhost/staff', assign });
	});
	afterEach(() => {
		page.route.id = null;
		page.params = {};
	});

	function draw(adminUrl: string | null) {
		const { container } = render(StaffLayout, {
			data: {
				user: { email: 'camille@example.com', role: adminUrl ? 'admin' : 'staff' },
				adminUrl,
				scanTargets: [],
				doorDays: [],
				headerActions: { invite: [], closeBookings: [], walkIn: [] },
			} as never,
			children: createRawSnippet(() => ({ render: () => '<p>La liste des invités</p>' })),
		});
		return within(container);
	}
	const beside = (app: ReturnType<typeof within>) => within(app.getByRole('complementary', { name: 'Menu principal' }));
	/** The ⋮ of a phone, opened. Its menu is drawn outside the layout. */
	async function phoneMenu(app: ReturnType<typeof within>) {
		await fireEvent.keyDown(header(app).getByRole('button', { name: 'Menu' }), { key: 'Enter' });
		return within(await screen.findByRole('menu'));
	}

	it('is in the menu of a computer and in the ⋮ of a phone, in the same tab', async () => {
		const app = draw(ADMIN_APP);
		const links = [beside(app).getByRole('link', { name: 'Espace Admin' }), (await phoneMenu(app)).getByRole('menuitem', { name: 'Espace Admin' })];
		for (const link of links) {
			expect(link).toHaveAttribute('href', ADMIN_APP);
			expect(link).not.toHaveAttribute('target');
		}
	});

	it('leads to the page of the Event that is open', async () => {
		page.route.id = '/(staff)/staff/events/[id]';
		page.params = { id: 'e1' };
		const app = draw(ADMIN_APP);
		expect(beside(app).getByRole('link', { name: 'Espace Admin' })).toHaveAttribute('href', `${ADMIN_APP}/events/e1`);
		expect((await phoneMenu(app)).getByRole('menuitem', { name: 'Espace Admin' })).toHaveAttribute('href', `${ADMIN_APP}/events/e1`);
	});

	it('is not there for a Staff member', async () => {
		const app = draw(null);
		expect((await phoneMenu(app)).queryByRole('menuitem', { name: 'Espace Admin' })).toBeNull();
		expect(screen.queryByText('Espace Admin')).toBeNull();
	});

	it.each(['beside', 'in the ⋮'])('leaves once the server has answered: %s', async (where) => {
		const app = draw(ADMIN_APP);
		const link =
			where === 'beside'
				? beside(app).getByRole('link', { name: 'Espace Admin' })
				: (await phoneMenu(app)).getByRole('menuitem', { name: 'Espace Admin' });

		expect(await fireEvent.click(link)).toBe(false);

		await waitFor(() => expect(assign).toHaveBeenCalledExactlyOnceWith(ADMIN_APP));
	});

	it('keeps the guest list on screen without a network, and says why', async () => {
		noNetwork();
		const app = draw(ADMIN_APP);

		await fireEvent.click(beside(app).getByRole('link', { name: 'Espace Admin' }));

		await waitFor(() => expect(messages(app)).toBe(1));
		expect(assign).not.toHaveBeenCalled();
	});
});

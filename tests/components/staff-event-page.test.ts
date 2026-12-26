/** The page of an event in the staff app, when the network leaves and comes back. */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventActionsMenu from '../../src/lib/components/staff/event-menu/EventActionsMenu.svelte';
import { queueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { addPendingArrival, pendingArrivalsFor } from '../../src/lib/staff/offline/pending-arrivals.svelte.ts';
import type { ArrivalEntry } from '../../src/lib/staff/offline/replay.ts';
import EventPage from '../../src/routes/(staff)/staff/events/[id]/+page.svelte';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const stored = vi.hoisted(() => ({
	copy: null as { day: string; takenAt: string } | null,
	arrivals: [] as ArrivalEntry[],
}));
vi.mock('#lib/staff/offline/snapshot-store.ts', async (original) => ({
	...(await original<object>()),
	getSnapshot: async () => stored.copy,
	// The arrivals waiting on the phone; none was ever refused.
	withStore: async (name: string, _mode: string, run: (store: object) => unknown) =>
		run({
			getAll: () => (name === 'arrival-queue' ? [...stored.arrivals] : []),
			delete: (id: string) => (stored.arrivals = stored.arrivals.filter((entry) => entry.clientId !== id)),
		}),
}));

const server = vi.fn<typeof fetch>();
const asked = (what: string) => server.mock.calls.filter(([url]) => String(url).endsWith(what)).length;

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	vi.stubGlobal('fetch', server);
	server.mockImplementation(async () => new Response(null, { status: 204 }));
	Element.prototype.scrollIntoView = () => {};
	Object.assign(onlineState, { online: true, copyTakenAt: null });
	stored.copy = null;
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the phone’s copy of the day', () => {
	const drawPage = (canScan: boolean) =>
		render(WithToasts, {
			component: EventPage as never,
			data: {
				event: { id: 'e1', titleFr: 'Table d’hiver', titleEn: null, timeZone: 'Europe/Paris' },
				access: { day: '2026-12-26', canScan, permissions: ['scan_check_in'] },
				staffRoleName: 'Accueil',
				arrivees: null,
				brief: { general: null, roles: [] },
			},
		});

	it('is taken every three minutes, and as soon as the network is back', async () => {
		drawPage(true);
		await vi.advanceTimersByTimeAsync(1000);
		expect(asked('/snapshot')).toBe(1);
		await vi.advanceTimersByTimeAsync(3 * 60_000);
		expect(asked('/snapshot')).toBe(2);

		// Without a network, the layout asks whether it is back.
		flushSync(() => (onlineState.online = false));
		await vi.advanceTimersByTimeAsync(10 * 60_000);
		expect(asked('/snapshot')).toBe(2);

		flushSync(() => (onlineState.online = true));
		expect(asked('/snapshot')).toBe(3);
	});

	it('has its age said from the start, unless it is of another day', async () => {
		stored.copy = { day: '2026-12-25', takenAt: '2026-12-25T21:00:00Z' };
		const { unmount } = drawPage(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(onlineState.copyTakenAt).toBeNull();
		unmount();

		stored.copy = { day: '2026-12-26', takenAt: '2026-12-26T18:36:00Z' };
		drawPage(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(onlineState.copyTakenAt).toBe('2026-12-26T18:36:00Z');
	});

	it('is not for someone who lets nobody in', async () => {
		drawPage(false);
		await vi.advanceTimersByTimeAsync(4 * 60_000);
		expect(asked('/snapshot')).toBe(0);
	});
});

describe('the arrivals recorded without a network', () => {
	const arrival = (clientId: string, eventId: string, reservationId: string): ArrivalEntry => ({
		clientId, eventId, reservationId, guestName: 'Greta Olsen', guests: 2, method: 'manual', queuedAt: `2026-12-26T19:0${clientId}:00Z`,
	});
	const pageOf = (id: string) => ({
		event: { id, titleFr: 'Table d’hiver', titleEn: null, timeZone: 'Europe/Paris' },
		access: { day: '2026-12-26', canManualCheckIn: true, permissions: [] },
		staffRoleName: 'Accueil',
		arrivees: null,
		brief: { general: null, roles: [] },
	});
	const recorded = Response.json({ type: 'success', status: 200, data: '[{}]' });

	beforeEach(() => {
		stored.arrivals = [arrival('1', 'yesterday', 'r1'), arrival('2', 'e1', 'r2')];
		for (const { reservationId, guests } of stored.arrivals) addPendingArrival(reservationId, guests);
		server.mockImplementation(async () => recorded.clone());
	});

	it('all leave, those of another event too: this page would not be read again otherwise', async () => {
		render(WithToasts, { component: EventPage as never, data: pageOf('e1') });
		await vi.advanceTimersByTimeAsync(0);
		expect(asked('/staff/events/yesterday?/checkIn')).toBeGreaterThan(0);
		expect(asked('/staff/events/e1?/checkIn')).toBeGreaterThan(0);
		expect(stored.arrivals).toEqual([]);
		expect(queueState.pending).toBe(0);
	});

	it('stay counted by the phone until the page that counts them has come', async () => {
		// The data does not come: SvelteKit waits, and the page on screen stays.
		refreshAll.mockImplementationOnce(() => new Promise(() => {}));
		const { rerender } = render(WithToasts, { component: EventPage as never, data: pageOf('e1') });
		await vi.advanceTimersByTimeAsync(0);
		expect(stored.arrivals).toEqual([]);
		expect(pendingArrivalsFor('r2')).toBe(2);

		await rerender({ component: EventPage as never, data: pageOf('e1') });
		expect(pendingArrivalsFor('r2')).toBe(0);
		expect(pendingArrivalsFor('r1')).toBe(0);
	});

	it('wait for the app when something else answers in its place, and go again', async () => {
		server.mockImplementation(async () => new Response('<h1>Bad Gateway</h1>', { status: 502 }));
		render(WithToasts, { component: EventPage as never, data: pageOf('e1') });
		await vi.advanceTimersByTimeAsync(0);
		expect(stored.arrivals).toHaveLength(2);
		expect(onlineState.online).toBe(false);

		server.mockImplementation(async () => recorded.clone());
		flushSync(() => (onlineState.online = true));
		await vi.advanceTimersByTimeAsync(0);
		expect(stored.arrivals).toEqual([]);
	});
});

describe('« Actualiser », in the menu of the event', () => {
	const choose = async () => {
		await fireEvent.keyDown(screen.getByRole('button', { name: 'Plus d\'actions' }), { key: 'Enter' });
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Actualiser' }));
	};

	it('reads the page again, or says that there is no network', async () => {
		vi.useRealTimers();
		render(WithToasts, { component: EventActionsMenu as never });
		await choose();
		await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());

		server.mockRejectedValue(new TypeError('Failed to fetch'));
		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		await choose();
		await waitFor(() => expect(toastsShown()).toEqual(['Réessayez dans un instant.']));
		expect(refreshAll).toHaveBeenCalledOnce();
	});
});

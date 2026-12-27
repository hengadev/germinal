/** The page of an event in the staff app, when the network leaves and comes back. */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HeaderActions from '../../src/lib/components/staff/nav/HeaderActions.svelte';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import EventPage from '../../src/routes/(staff)/staff/events/[id]/+page.svelte';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const stored = vi.hoisted(() => ({ copy: null as { day: string; takenAt: string } | null }));
vi.mock('#lib/staff/offline/snapshot-store.ts', async (original) => ({
	...(await original<object>()),
	getSnapshot: async () => stored.copy,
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
				about: { days: [], place: [], moment: null },
				openTasks: 0,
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

describe('« Actualiser », in the menu of the header', () => {
	const choose = async () => {
		await fireEvent.keyDown(screen.getByRole('button', { name: 'Menu' }), { key: 'Enter' });
		await fireEvent.click(await screen.findByRole('menuitem', { name: 'Actualiser' }));
	};

	it('reads the page again, or says that there is no network', async () => {
		vi.useRealTimers();
		render(WithToasts, { component: HeaderActions as never, targets: { invite: [], closeBookings: [], walkIn: [] } });
		await choose();
		await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());

		server.mockRejectedValue(new TypeError('Failed to fetch'));
		await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
		await choose();
		await waitFor(() => expect(toastsShown()).toEqual(['Réessayez dans un instant.']));
		expect(refreshAll).toHaveBeenCalledOnce();
	});
});

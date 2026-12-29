/** A new version of the site is published while pages are open: none of them loads again by itself. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RootLayout from '../../src/routes/+layout.svelte';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import EventEditorPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { newVersion, versionReady, withoutReload } from '../../src/lib/pwa/new-version.svelte.ts';
import { queueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import type { ArrivalEntry } from '../../src/lib/staff/offline/replay.ts';
import { newPhone, store, stored } from '../fixtures/phone-storage.ts';
import { arriveAt } from './app-navigation.ts';
import { page } from './app-state.ts';
import { publishNewVersion, registerSW } from './pwa-register.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => {} }));

const reload = vi.fn();
const server = vi.fn<typeof fetch>();
const sent = () => server.mock.calls.filter(([url]) => String(url).includes('?/')).length;
const answer = (url: string) =>
	url.includes('?/')
		? Response.json({ type: 'success', status: 200, data: '[{}]' })
		: new Response(null, { status: 204 });

beforeEach(() => {
	const address = new URL('http://localhost/staff/events/e1');
	vi.stubGlobal('location', Object.assign(address, { reload }));
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	vi.stubGlobal('fetch', server);
	server.mockImplementation(async (url) => answer(String(url)));
	Element.prototype.animate = () => ({ cancel() {} }) as never;
	newVersion.ready = false;
	onlineState.online = true;
	Object.assign(queueState, { pending: 0, sending: false, conflicts: [] });
	newPhone();
});
afterEach(() => {
	page.route.id = null;
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('a page left open', () => {
	async function open() {
		render(RootLayout, { children: createRawSnippet(() => ({ render: () => '<p>Page</p>' })) });
		await waitFor(() => expect(registerSW).toHaveBeenCalled());
	}

	it('does not load again by itself: the next change of page does it, once', async () => {
		await open();
		publishNewVersion();
		expect(newVersion.ready).toBe(true);
		expect(reload).not.toHaveBeenCalled();

		arriveAt('/staff');
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it('stays while only its address changes, as a search box or a tab writes it', async () => {
		await open();
		publishNewVersion();
		arriveAt('/staff/events/e1?onglet=cuisine', { shallow: true });
		arriveAt('/staff/events/e1?page=2');
		expect(reload).not.toHaveBeenCalled();
	});

	it('changes page without loading again when no version is ready, or without a network', async () => {
		await open();
		arriveAt('/staff');
		publishNewVersion();
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
		arriveAt('/staff');
		expect(reload).not.toHaveBeenCalled();
	});

	it('waits when the new page is opened to type in it', async () => {
		await open();
		publishNewVersion();
		await withoutReload(async () => arriveAt('/staff/events/e2'));
		expect(reload).not.toHaveBeenCalled();
	});
});

describe('the line under the name of the Staff app', () => {
	function draw(route = '/(staff)/staff/events/[id]') {
		page.route.id = route;
		const { container } = render(WithToasts, {
			component: StaffLayout as never,
			data: {
				user: { email: 'camille@example.com', role: 'staff' },
				scanTargets: [],
				doorDays: [],
				headerActions: { invite: [], closeBookings: [], walkIn: [] },
			},
			children: createRawSnippet(() => ({ render: () => '<p>La liste des invités</p>' })),
		});
		// The sidebar of a computer says it too: here the phone.
		const header = within(container.querySelector<HTMLElement>('header')!);
		return {
			said: () => header.getByRole('status').textContent!.replace(/\s+/g, ' ').trim(),
			recharger: () => header.queryByRole('button', { name: 'Recharger' }),
		};
	}

	it('says on the event page that a version is ready, and loads it on a tap only', async () => {
		const line = draw();
		expect(line.said()).toBe('');
		flushSync(versionReady);
		expect(line.said()).toContain('Nouvelle version disponible.');
		expect(reload).not.toHaveBeenCalled();

		await fireEvent.click(line.recharger()!);
		await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
	});

	it('says nothing on the other pages', () => {
		const line = draw('/(staff)/staff/taches');
		flushSync(versionReady);
		expect(line.recharger()).toBeNull();
	});

	it('gives way to arrivals that have not reached the server', async () => {
		const line = draw();
		await waitsHere();
		flushSync(() => {
			versionReady();
			queueState.pending = 1;
		});
		expect(line.said()).toBe('1 arrivée en attente');
		expect(line.recharger()).toBeNull();
	});

	it('gives way to « Hors ligne »', () => {
		const line = draw();
		flushSync(() => {
			versionReady();
			onlineState.online = false;
		});
		expect(line.said()).toBe('Hors ligne');
		expect(line.recharger()).toBeNull();
	});

	// Kept by another tab since this one has looked.
	const arrival: ArrivalEntry = { clientId: 'c1', eventId: 'e2', reservationId: 'r1', guestName: null, guests: 2, method: 'scan', queuedAt: '2026-12-26T19:00:00Z' };
	const waitsHere = () => new Promise((resolve) => setTimeout(resolve, 20)).then(() => store('arrival-queue', arrival));

	it('sends the arrivals waiting, of any event, before it loads the page', async () => {
		const line = draw();
		await waitsHere();
		flushSync(versionReady);
		await fireEvent.click(line.recharger()!);
		await waitFor(() => expect(reload).toHaveBeenCalled());
		expect(sent()).toBe(1);
		expect(stored('arrival-queue')).toEqual([]);
	});

	it.each([
		['the server does not answer', '/staff/ping'],
		['an arrival cannot be sent', '?/'],
	])('keeps the page when %s', async (_, failing) => {
		server.mockImplementation(async (url) => {
			if (String(url).includes(failing)) throw new TypeError('Failed to fetch');
			return answer(String(url));
		});
		const line = draw();
		await waitsHere();
		flushSync(versionReady);
		await fireEvent.click(line.recharger()!);
		await waitFor(() => expect(screen.getAllByText('Réessayez dans un instant.').length).toBeGreaterThan(0));
		expect(reload).not.toHaveBeenCalled();
		expect(stored('arrival-queue')).toEqual([arrival]);
	});
});

describe('the event editor', () => {
	const draft = {
		event: { id: 'new', titleFr: '', visibility: 'draft', timeZone: 'Europe/Paris', media: [] },
		days: [],
		schedule: [],
		pricing: { menus: [], services: [], currency: 'EUR' },
		reservations: [],
		promoCodes: [],
		hasReservations: false,
	};

	it('says that a version is ready, and keeps the empty draft that « Recharger » loads again', async () => {
		const beacon = vi.fn(() => true);
		Object.assign(navigator, { sendBeacon: beacon });
		server.mockImplementation(async () => Response.json([]));
		render(WithToasts, { component: EventEditorPage as never, data: draft, form: null });
		expect(screen.queryByRole('button', { name: 'Recharger' })).toBeNull();

		flushSync(versionReady);
		await fireEvent.click(screen.getByRole('button', { name: 'Recharger' }));
		expect(reload).toHaveBeenCalledTimes(1);
		document.dispatchEvent(new Event('pagehide'));
		expect(beacon).not.toHaveBeenCalled();
	});
});

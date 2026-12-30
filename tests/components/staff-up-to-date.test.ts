/**
 * Several people work on the same Day: the staff app reads the page on screen again every
 * thirty seconds and when the phone wakes up, unless that would disturb.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import PartyCard from '../../src/lib/components/staff/arrivees/PartyCard.svelte';
import { closeEventPicker, pickEvent } from '../../src/lib/components/staff/nav/event-picker.svelte.ts';
import { closeScanOverlay, openScanOverlay } from '../../src/lib/components/staff/scanner/scan-overlay.svelte.ts';
import { queueState } from '../../src/lib/staff/offline/arrival-queue.svelte.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import { accept, answerWith } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { page } from './app-state.ts';
import WithToasts from './WithToasts.svelte';

const server = vi.fn<typeof fetch>();
const network = () => server.mockImplementation(async () => new Response(null, { status: 204 }));
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);
const reads = () => refreshAll.mock.calls.length;

let hidden = false;
/** The phone goes to the pocket, or comes out of it. */
function screenOff(off: boolean) {
	hidden = off;
	document.dispatchEvent(new Event('visibilitychange'));
}

/** The layout around the page of an event, during a Day unless said otherwise. */
function drawLayout(day: string | null = '2026-12-26') {
	page.data = { access: { day } };
	history.replaceState(null, '', '/staff/events/e1');
	return render(StaffLayout, {
		data: {
			user: { email: 'camille@example.com', role: 'staff' },
			scanTargets: [],
			doorDays: [],
			headerActions: { invite: [], closeBookings: [], walkIn: [] },
		} as never,
		children: createRawSnippet(() => ({ render: () => '<p>La liste des invités</p>' })),
	});
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	vi.stubGlobal('fetch', server);
	network();
	Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
	hidden = false;
	Object.assign(onlineState, { online: true, copyTakenAt: null });
	Object.assign(queueState, { pending: 0, sending: false, conflicts: [] });
});
afterEach(() => {
	// Closed while the browser of the tests still has what the sheets ask of it.
	flushSync(() => {
		closeEventPicker();
		closeScanOverlay();
	});
	page.data = {};
	refreshAll.mockReset();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('during a Day', () => {
	it('reads the page again every thirty seconds, once each time', async () => {
		drawLayout();
		await seconds(29);
		expect(server).not.toHaveBeenCalled();
		await seconds(1);
		expect(reads()).toBe(1);
		expect(server).toHaveBeenCalledOnce();
		await seconds(60);
		expect(reads()).toBe(3);
		expect(server).toHaveBeenCalledTimes(3);
	});

	it('reads nothing outside a Day, or once the page of the event is left', async () => {
		drawLayout(null);
		await seconds(120);
		expect(server).not.toHaveBeenCalled();
	});

	it('reads nothing while the page is hidden, and at once when the phone wakes up', async () => {
		drawLayout();
		await seconds(5);
		screenOff(true);
		await seconds(600);
		expect(server).not.toHaveBeenCalled();

		screenOff(false);
		await seconds(0);
		expect(reads()).toBe(1);
		// The thirty seconds start again from there.
		await seconds(29);
		expect(reads()).toBe(1);
		await seconds(1);
		expect(reads()).toBe(2);
	});

	it.each([
		['a sheet', () => pickEvent('Nouvelle invitation (offerte)', [{ eventId: 'e1', title: 'Table d’hiver' }], () => {}), closeEventPicker],
		['the scanner', () => openScanOverlay([{ eventId: 'e1' }, { eventId: 'e2' }]), closeScanOverlay],
		['an open menu', () => document.body.insertAdjacentHTML('beforeend', '<div role="menu"></div>'), () => document.querySelector('body > [role="menu"]')!.remove()],
		['arrivals waiting to be sent', () => (queueState.pending = 2), () => (queueState.pending = 0)],
		['arrivals being sent', () => (queueState.sending = true), () => (queueState.sending = false)],
	])('reads nothing with %s, then what has been held back', async (_what, start, end) => {
		drawLayout();
		await seconds(0);
		flushSync(start);
		await seconds(29);
		screenOff(false);
		await seconds(0);
		expect(server).not.toHaveBeenCalled();

		flushSync(end);
		// A sheet leaves the screen in a moment.
		await seconds(2);
		expect(reads()).toBe(1);
	});

	it('reads nothing while a form of the list is running', async () => {
		let answer!: (result: never) => void;
		answerWith(new Promise((resolve) => (answer = resolve)));
		drawLayout();
		render(WithToasts, {
			component: PartyCard,
			party: { id: 'r1', guestName: 'Greta Olsen', quantity: 2, arrived: 0, balanceAmount: 13000, balanceSettledAt: null, currency: 'EUR' },
			fields: { guestList: true, dietary: false, contact: false },
			timeZone: 'Europe/Paris',
			canSettle: true,
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Greta Olsen' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Marquer réglé' }));
		await seconds(60);
		expect(server).not.toHaveBeenCalled();

		answer({ type: 'success', status: 200, data: {} } as never);
		await seconds(2);
		expect(reads()).toBe(1);
		accept('');
	});

	it('keeps the page when a sheet is opened while the server is being asked', async () => {
		let come!: (answer: Response) => void;
		server.mockImplementation(() => new Promise((resolve) => (come = resolve)));
		drawLayout();
		await seconds(30);
		flushSync(() => openScanOverlay([{ eventId: 'e1' }, { eventId: 'e2' }]));
		come(new Response(null, { status: 204 }));
		await seconds(1);
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it.each([
		['drops right after the server has answered', async () => Promise.reject(new TypeError('Failed to fetch'))],
		['drops in the middle of the data', async () => new Response(new ReadableStream({ start: (data) => data.error(new TypeError('network error')) }))],
		['is there, but not the server', async () => new Response('<h1>Bad Gateway</h1>', { status: 502 })],
	])('keeps the page on screen when the network %s', async (_when, data) => {
		// SvelteKit asks for the data, then draws the page again, or an error page.
		let drawnAgain = 0;
		refreshAll.mockImplementation(async () => {
			await window.fetch(`${location.pathname}/__data.json?x-sveltekit-invalidated=11`).catch(() => {});
			drawnAgain++;
		});
		server.mockImplementation(async (url) =>
			String(url).includes('__data.json') ? data() : new Response(null, { status: 204 })
		);
		drawLayout();
		await seconds(30);
		expect(reads()).toBe(1);
		expect(drawnAgain).toBe(0);
		expect(onlineState.online).toBe(false);

		// The layout asks whether the network is back, then the page is read.
		server.mockImplementation(async (url) =>
			String(url).includes('__data.json') ? Response.json({}) : new Response(null, { status: 204 })
		);
		await seconds(10);
		expect(onlineState.online).toBe(true);
		expect(drawnAgain).toBe(1);
	});

	it('lets the server refuse the page: whoever may no longer see it is told', async () => {
		let status = 0;
		refreshAll.mockImplementation(async () => {
			status = (await window.fetch(`${location.pathname}/__data.json`)).status;
		});
		server.mockImplementation(async (url) =>
			String(url).includes('__data.json') ? Response.json({}, { status: 403 }) : new Response(null, { status: 204 })
		);
		drawLayout();
		await seconds(30);
		expect(status).toBe(403);
		expect(onlineState.online).toBe(true);
	});

	it('keeps the page on screen without an answer, and leaves the rest to the return of the network', async () => {
		server.mockRejectedValue(new TypeError('Failed to fetch'));
		drawLayout();
		await seconds(30);
		expect(refreshAll).not.toHaveBeenCalled();
		expect(onlineState.online).toBe(false);
		expect(screen.getByText('La liste des invités')).toBeInTheDocument();

		network();
		await seconds(10);
		expect(reads()).toBe(1);
	});
});

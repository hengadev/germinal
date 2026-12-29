/**
 * The page the browser keeps for a page opened without a network (vite.config.ts), on the
 * three addresses. Nothing else can be loaded then.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newPhone, phone, store, stored } from '../fixtures/phone-storage.ts';

const html = readFileSync('static/offline.html', 'utf8');

describe('static/offline.html', () => {
	it('stands alone: no font, no image, no style and no script from elsewhere', () => {
		expect(html).not.toMatch(/<link|<img|<iframe|\ssrc=|url\(|@import|@font-face/i);
	});

	it('says it in French, then in English, with a way to try again', () => {
		const [french, english] = html.split('lang="en"');
		expect(html).toMatch(/<html lang="fr">/);
		expect(french).toContain('Pas de réseau.');
		expect(french).toContain('Cette page s’ouvrira quand il sera revenu.');
		expect(french).toContain('<a href="">Réessayer</a>');
		expect(english).toContain('No network. This page will open when it is back.');
	});

	it('looks like the page of a site that fails', () => {
		const look = (page: string) => page.match(/<style>[\s\S]*<\/style>/)![0];
		expect(look(html)).toBe(look(readFileSync('src/error.html', 'utf8')));
	});
});

const server = vi.fn();
/** Runs the page's own script. Says how many times the page has been asked for again. */
function openOffline() {
	vi.useFakeTimers();
	vi.stubGlobal('fetch', server);
	document.body.innerHTML = '<a href="">Réessayer</a>';
	const again = vi.fn((event: Event) => event.preventDefault());
	document.querySelector('a')!.addEventListener('click', again);
	new Function(html.match(/<script>([\s\S]*)<\/script>/)![1])();
	return again;
}
beforeEach(newPhone);
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('the page asked for', () => {
	it('opens as soon as the browser says that the network is back', () => {
		const again = openOffline();
		dispatchEvent(new Event('online'));
		expect(again).toHaveBeenCalledOnce();
	});

	it('opens once the server answers, when the browser says nothing', async () => {
		server.mockRejectedValue(new TypeError('Failed to fetch'));
		const again = openOffline();
		await vi.advanceTimersByTimeAsync(30_000);
		expect(server).toHaveBeenCalledTimes(3);
		expect(again).not.toHaveBeenCalled();

		server.mockResolvedValue(new Response(null, { status: 200 }));
		await vi.advanceTimersByTimeAsync(10_000);
		expect(again).toHaveBeenCalledOnce();
	});

	it('is left to the door, once the door has taken the place of this page', async () => {
		server.mockClear().mockResolvedValue(new Response(null, { status: 200 }));
		const again = openOffline();
		document.body.innerHTML = '';
		dispatchEvent(new Event('online'));
		await vi.advanceTimersByTimeAsync(30_000);
		expect(server).not.toHaveBeenCalled();
		expect(again).not.toHaveBeenCalled();
	});
});

describe('what the Staff app keeps of the guests on the phone', () => {
	const arrival = { clientId: 'c1', eventId: 'e1', guests: 2 };
	const openAt = async (now: string) => {
		vi.useFakeTimers({ now: new Date(now) });
		openOffline();
		await vi.advanceTimersByTimeAsync(0);
	};

	it.each([
		['stays until the Day is over', '2026-12-27T04:59:59Z', '2026-12-27T05:00:00Z', 1],
		['is erased once it is', '2026-12-27T05:00:00Z', '2026-12-27T05:00:00Z', 0],
		['is erased when an earlier version has kept it', '2026-12-26T20:00:00Z', undefined, 0],
	])('%s, and never an arrival that waits', async (_what, now, endsAt, left) => {
		store('day-snapshots', { eventId: 'e1', endsAt });
		store('arrival-queue', arrival);
		store('arrival-conflicts', arrival);
		await openAt(now);
		expect(stored('day-snapshots')).toHaveLength(left);
		expect(stored('arrival-queue')).toEqual([arrival]);
		expect(stored('arrival-conflicts')).toEqual([arrival]);
	});

	it('creates nothing for who has never used it: the public site shows this page too', async () => {
		await openAt('2026-12-27T05:00:00Z');
		expect(phone.created).toBe(false);
	});
});

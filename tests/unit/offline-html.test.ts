/**
 * The page the browser keeps for a page opened without a network (vite.config.ts), on the
 * three addresses. Nothing else can be loaded then.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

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

describe('the page asked for', () => {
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
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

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
});

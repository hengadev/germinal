/**
 * Signed out, a page of Admin or Staff that the browser kept shows nothing: the root layout names
 * the cookie of who it was drawn for, and the script of app.html looks for it when the page comes
 * back. The script is run as the browser does, from app.html.
 */
import { render } from '@testing-library/svelte';
import { readFileSync } from 'node:fs';
import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RootLayout from '../../src/routes/+layout.svelte';
import { page } from './app-state.ts';

const appHtml = readFileSync('src/app.html', 'utf8');
const script = [...appHtml.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
	.map(([, body]) => body)
	.find((body) => body.includes('germinal-signed-in'))!;

const INES = 'signed_in=ines';
const reload = vi.fn();
let listeners: [string, EventListener, boolean?][] = [];

/** What the browser does with the script of a page it opens, and how it came to it. */
function runScript(cameBy = 'navigate') {
	new Function('location', 'addEventListener', 'performance', script)(
		{ reload },
		(type: string, listener: EventListener, capture?: boolean) => {
			listeners.push([type, listener, capture]);
			window.addEventListener(type, listener, capture);
		},
		{ getEntriesByType: () => [{ type: cameBy }] }
	);
}

function draw(signedInMark?: string) {
	page.data = { signedInMark };
	render(RootLayout, { children: createRawSnippet(() => ({ render: () => '<p>Camille Martin</p>' })) });
}

const signIn = (cookie: string) => (document.cookie = `${cookie}; path=/`);
const signOut = () => (document.cookie = 'signed_in=; path=/; max-age=0');
const givenBack = (persisted = true) => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted }));
const hidden = () => document.documentElement.style.display === 'none';

beforeEach(() => {
	signIn(INES);
});

afterEach(() => {
	listeners.forEach(([type, listener, capture]) => window.removeEventListener(type, listener, capture));
	listeners = [];
	document.documentElement.style.display = '';
	signOut();
	reload.mockClear();
	page.data = {};
});

describe('a page given back by the browser', () => {
	it('stays as it is while signed in, and nothing is asked', () => {
		draw(INES);
		runScript();
		givenBack();

		expect(hidden()).toBe(false);
		expect(reload).not.toHaveBeenCalled();
	});

	it('hides, then is read again, once signed out', () => {
		draw(INES);
		runScript();
		signOut();
		givenBack();

		expect(hidden()).toBe(true);
		expect(reload).toHaveBeenCalledOnce();
	});

	it('does so too when someone else has signed in since', () => {
		draw(INES);
		runScript();
		signOut();
		signIn('signed_in=camille');
		givenBack();

		expect(hidden()).toBe(true);
		expect(reload).toHaveBeenCalledOnce();
	});

	it('is checked too when it comes from the cache, its script run anew', () => {
		draw(INES);
		signOut();
		runScript();

		expect(hidden()).toBe(true);
		expect(reload).toHaveBeenCalledOnce();
	});

	it('is not read again for ever where the browser refuses the cookie', () => {
		draw(INES);
		signOut();
		runScript('reload');

		expect(hidden()).toBe(false);
		expect(reload).not.toHaveBeenCalled();

		givenBack();
		expect(hidden()).toBe(true);
	});

	it('is left alone when it was not given back', () => {
		draw(INES);
		runScript();
		signOut();
		givenBack(false);

		expect(hidden()).toBe(false);
	});

	it('asks nothing before leaving, whatever was typed in it', () => {
		const question = vi.fn();
		window.addEventListener('beforeunload', question);
		draw(INES);
		runScript();
		signOut();
		givenBack();
		window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
		window.removeEventListener('beforeunload', question);

		expect(question).not.toHaveBeenCalled();
	});

	it('of the login page or the public site, is never touched', () => {
		draw();
		signOut();
		runScript();
		givenBack();

		expect(hidden()).toBe(false);
		expect(reload).not.toHaveBeenCalled();
	});
});

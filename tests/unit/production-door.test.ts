/**
 * The door of the Staff app, run from the files of the production build: SvelteKit has not
 * started on that page, and no server answers. The component itself is tested in
 * tests/components/staff-door.test.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newPhone, store } from '../fixtures/phone-storage.ts';
import { CLIENT, noBuild } from '../fixtures/production-build.ts';

const copy = {
	eventId: 'e1', account: 'u1', signedInMark: 'signed_in=u1', firstName: 'Camille', title: 'Table d’hiver', scans: true, admitsByHand: true,
	day: '2099-01-22', endsAt: '2099-01-23T05:00:00.000Z', takenAt: '2099-01-22T18:42:00Z', timeZone: 'Europe/Paris', seatings: []
};
const styles = new MutationObserver((changes) => {
	// The browser of the tests loads no style: it is told that it came.
	for (const { addedNodes } of changes)
		for (const node of addedNodes) if (node instanceof HTMLLinkElement) queueMicrotask(() => node.dispatchEvent(new Event('load')));
});

/** Shows the page the service worker keeps, and runs its scripts. */
async function openPage(times: string) {
	const html = readFileSync(`${CLIENT}/staff-offline.html`, 'utf8');
	const page = new DOMParser().parseFromString(html, 'text/html');
	document.head.replaceChildren(...page.head.children);
	document.body.replaceChildren(...page.body.children);
	const script = document.querySelector<HTMLScriptElement>('script[type="module"]')!;
	const file = pathToFileURL(path.resolve(CLIENT + new URL(script.src).pathname)).href;
	await import(/* @vite-ignore */ `${file}?${times}`);
}

describe.skipIf(noBuild)('the page of the Staff app without a network, once built', () => {
	beforeEach(() => {
		newPhone();
		vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
		vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));
		styles.observe(document.head, { childList: true });
	});
	afterEach(() => {
		styles.disconnect();
		document.cookie = 'signed_in=; max-age=0';
		vi.unstubAllGlobals();
	});
	const said = () => document.body.innerText ?? [...document.body.children].filter((e) => e.tagName !== 'SCRIPT').map((e) => e.textContent).join(' ');

	it('says « Pas de réseau » to who has signed out, and keeps no guest', async () => {
		store('day-snapshots', copy);
		await openPage('signed-out');
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(said()).toContain('Pas de réseau.');
		expect(said()).not.toContain('Table d’hiver');
	});

	it('opens the door with the copy of who is signed in', async () => {
		document.cookie = 'signed_in=u1';
		store('day-snapshots', copy);
		await openPage('signed-in');
		await vi.waitFor(() => expect(document.querySelector('h1')).toHaveTextContent('Table d’hiver'), 5_000);
		expect(said().replace(/\s/g, ' ')).toContain('Hors ligne · copie de 19 h 42');
		expect(said()).not.toContain('Pas de réseau.');
		expect(document.querySelector('head > style')).toBeNull();
		expect(document.title).toBe('Hors ligne | Portail Staff');
	});
});

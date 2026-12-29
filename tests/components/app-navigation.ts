/** Stands in for SvelteKit's `$app/navigation` in the component tests, which can read what was asked of it. */
import { onMount } from 'svelte';
import { vi } from 'vitest';
import type { AfterNavigate, BeforeNavigate } from '$app/navigation';
import { start } from './app-navigating.svelte.ts';

export const refreshAll = vi.fn(async () => {});
export const invalidate = vi.fn(async (_what: string) => {});
export const goto = vi.fn(async (_href: string | URL, _options?: object) => {});

/** The data of a page asked for ahead: a test says here when it comes, or that it does not. */
export const preloadData = vi.fn(async (_href: string): Promise<{ type: string }> => ({ type: 'loaded' }));

/** How the next page drawn is arrived at: a first load, a reload, unless a test says otherwise. */
let arrival: { type: string; from: { url: URL } | null } = { type: 'enter', from: null };

/** The next page drawn is opened from `path`, by a link (`goto`) or with Back (`popstate`). */
export function arriveFrom(path: string, type: 'goto' | 'popstate') {
	arrival = { type, from: { url: new URL(path, location.href) } };
}

/** The pages that asked to be told once another has opened, as long as they are drawn. */
const arrived = new Set<(navigation: AfterNavigate) => void>();

/** A page is told once it is drawn how it was arrived at, then of the pages opened after it. */
export function afterNavigate(callback: (navigation: AfterNavigate) => void) {
	onMount(() => {
		// SvelteKit says `shallow` of a Back to an address changed without loading a page,
		// which all those of the tabs are.
		callback({ ...arrival, shallow: arrival.type === 'popstate' } as unknown as AfterNavigate);
		arrived.add(callback);
		return () => {
			arrived.delete(callback);
			arrival = { type: 'enter', from: null };
		};
	});
}

/** Says that a page has opened, from the one at `location`. Shallow: only the address has changed. */
export function arriveAt(path: string, { shallow = false, type = 'link' } = {}) {
	const from = new URL(location.href), to = new URL(path, from);
	const navigation = { type, shallow, from: { url: from }, to: { url: to } };
	for (const tell of [...arrived]) tell(navigation as unknown as AfterNavigate);
}

/** What is kept of each page left, for a test to take and to give back, as long as it is drawn. */
export const snapshots = new Map<string, { capture: () => unknown; restore: (value: any) => void }>();

export function snapshot(options: { id: string; capture: () => unknown; restore: (value: any) => void }) {
	onMount(() => {
		snapshots.set(options.id, options);
		return () => snapshots.delete(options.id);
	});
}

/** The pages that asked to be told before they are left, as long as they are drawn. */
const told = new Set<(navigation: BeforeNavigate) => void>();

export function beforeNavigate(callback: (navigation: BeforeNavigate) => void) {
	onMount(() => {
		told.add(callback);
		return () => told.delete(callback);
	});
}

/**
 * Leaves for another page, by a link or with Back, or for another site; or closes or reloads
 * the tab (`leave`), which has no page to go to. Says whether the page lets it happen.
 */
export function leaveFor(path: string, type: 'link' | 'popstate' | 'leave' = 'link'): boolean {
	let kept = false;
	const from = new URL(location.href), to = new URL(path, from);
	const navigation = {
		type,
		...(type === 'popstate' && { delta: -1 }),
		willUnload: type === 'leave' || to.origin !== from.origin,
		from: { url: from },
		to: type === 'leave' ? null : { url: to },
		cancel: () => (kept = true),
	};
	for (const tell of [...told]) tell(navigation as unknown as BeforeNavigate);
	return !kept;
}

/** A change of page that nothing stops is under way, until `settle`. */
export function changePage(path: string, { type = 'goto', shallow = false, willUnload = false } = {}) {
	const from = new URL(location.href), to = new URL(path, from);
	const navigation = { type, shallow, willUnload, from: { url: from }, to: { url: to }, cancel: () => {} };
	for (const tell of [...told]) tell(navigation as unknown as BeforeNavigate);
	start(to, type, willUnload);
}

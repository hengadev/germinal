/** Stands in for SvelteKit's `$app/navigation` in the component tests, which can read what was asked of it. */
import { onMount } from 'svelte';
import { vi } from 'vitest';
import type { AfterNavigate, BeforeNavigate } from '$app/navigation';

export const refreshAll = vi.fn(async () => {});
export const invalidate = vi.fn(async (_what: string) => {});
export const goto = vi.fn(async (_href: string | URL, _options?: object) => {});

/** The data of a page asked for ahead: a test says here when it comes, or that it does not. */
export const preloadData = vi.fn(async (_href: string): Promise<{ type: string }> => ({ type: 'loaded' }));

/** The pages that asked to be told once another has opened, as long as they are drawn. */
const arrived = new Set<(navigation: AfterNavigate) => void>();

export function afterNavigate(callback: (navigation: AfterNavigate) => void) {
	onMount(() => {
		arrived.add(callback);
		return () => arrived.delete(callback);
	});
}

/** Says that a page has opened, from the one at `location`. Shallow: only the address has changed. */
export function arriveAt(path: string, { shallow = false } = {}) {
	const from = new URL(location.href), to = new URL(path, from);
	const navigation = { type: 'link', shallow, from: { url: from }, to: { url: to } };
	for (const tell of [...arrived]) tell(navigation as unknown as AfterNavigate);
}

/** The pages that asked to be told before they are left, as long as they are drawn. */
const told = new Set<(navigation: BeforeNavigate) => void>();

export function beforeNavigate(callback: (navigation: BeforeNavigate) => void) {
	onMount(() => {
		told.add(callback);
		return () => told.delete(callback);
	});
}

/** Leaves for another page, by a link or with Back, or for another site. Says whether the page lets it happen. */
export function leaveFor(path: string, type: 'link' | 'popstate' = 'link'): boolean {
	let kept = false;
	const from = new URL(location.href), to = new URL(path, from);
	const navigation = {
		type,
		...(type === 'popstate' && { delta: -1 }),
		willUnload: to.origin !== from.origin,
		from: { url: from },
		to: { url: to },
		cancel: () => (kept = true),
	};
	for (const tell of [...told]) tell(navigation as unknown as BeforeNavigate);
	return !kept;
}

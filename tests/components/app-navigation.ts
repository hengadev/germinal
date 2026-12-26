/** Stands in for SvelteKit's `$app/navigation` in the component tests, which can read what was asked of it. */
import { onMount } from 'svelte';
import { vi } from 'vitest';
import type { BeforeNavigate } from '$app/navigation';

export const refreshAll = vi.fn(async () => {});
export const goto = vi.fn(async () => {});

/** The pages that asked to be told before they are left, as long as they are drawn. */
const told = new Set<(navigation: BeforeNavigate) => void>();

export function beforeNavigate(callback: (navigation: BeforeNavigate) => void) {
	onMount(() => {
		told.add(callback);
		return () => told.delete(callback);
	});
}

/** Leaves for another page of the app, by a link or with Back. Says whether the page lets it happen. */
export function leaveFor(path: string, type: 'link' | 'popstate' = 'link'): boolean {
	let kept = false;
	const navigation = {
		type,
		...(type === 'popstate' && { delta: -1 }),
		willUnload: false,
		from: { url: new URL(location.href) },
		to: { url: new URL(path, location.href) },
		cancel: () => (kept = true),
	};
	for (const tell of [...told]) tell(navigation as unknown as BeforeNavigate);
	return !kept;
}

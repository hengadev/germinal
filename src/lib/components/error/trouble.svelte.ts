/**
 * What an error page knows of its trouble, and « Réessayer », for the three sites.
 *
 * To try again is to open the page at this address again. Not a reload of the browser:
 * without a network, that would replace the app with a page that has no way out.
 */
import { onMount } from 'svelte';
import { on } from 'svelte/events';
import { browser } from '$app/env';
import { goto } from '$app/navigation';
import { page } from '$app/state';
import { pageTrouble } from '#lib/page-error.ts';

/**
 * One state for the whole page: Admin and Staff draw each page twice, for phones and for
 * computers, and both copies hear that the network is back.
 */
export const retry = $state({ trying: false, failed: false });

let attempt: Promise<void> | null = null;

/** Tries once, however many times it is asked for meanwhile. */
export function tryAgain(): Promise<void> {
	attempt ??= openAgain().finally(() => (attempt = null));
	return attempt;
}

async function openAgain(): Promise<void> {
	retry.trying = true;
	retry.failed = false;
	try {
		await goto(page.url.href, { replace: true, refreshAll: true });
	} finally {
		retry.trying = false;
		retry.failed = page.error !== null;
	}
}

/** Follows the trouble of the page as long as it is shown. Opens it by itself when the network is back. */
export function followTrouble() {
	// Until the page has been tried again, even once the network is back.
	let offline = $state(browser && !navigator.onLine);
	const kind = $derived(pageTrouble(page.status, !offline));
	const canRetry = $derived(kind === 'offline' || kind === 'broken');

	onMount(() => {
		retry.failed = false;
		const lost = on(window, 'offline', () => (offline = true));
		const back = on(window, 'online', async () => {
			if (canRetry) await tryAgain();
			offline = false;
		});
		return () => {
			lost();
			back();
		};
	});

	return {
		get kind() {
			return kind;
		},
		get canRetry() {
			return canRetry;
		}
	};
}

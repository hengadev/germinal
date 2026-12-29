/**
 * Changing page in the Staff app, or reading the page again, without losing the one on
 * screen. When the data of a page does not come, SvelteKit puts an error page in its place:
 * at the door, the guest list would go with it. So the answer comes first, then the change.
 */
import { goto, preloadData, type BeforeNavigate } from '$app/navigation';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';
import { readPage as readAgain } from '#lib/utils/read-page.ts';
import { markOffline, markOnline } from './online-state.svelte.ts';
import { pageAsked } from './page-asked.svelte.ts';

let asking: Promise<boolean> | null = null;

/** Asks the server whether it answers. However many ask meanwhile, a single request leaves. */
export function serverAnswers(): Promise<boolean> {
	asking ??= ask().finally(() => (asking = null));
	return asking;
}

async function ask(): Promise<boolean> {
	// On a network too weak to answer in a few seconds, nothing else would come either.
	const answer = await fetch('/staff/ping', { cache: 'no-store', signal: AbortSignal.timeout(8_000) }).catch(() => null);
	if (!answer?.ok) {
		markOffline();
		return false;
	}
	markOnline();
	return true;
}

/** What was tapped cannot be done now. Tapped again, the message comes again: it does not pile up. */
export function sayNoNetwork(toast: ToastState) {
	const title = 'Pas de réseau';
	for (const shown of toast.toasts.filter((shown) => shown.title === title)) toast.remove(shown.id);
	toast.error(title, 'Réessayez dans un instant.');
}

/** Counts the pages asked for: when the answer for one comes late, another has been chosen. */
let asked = 0;

/** Opens the page asked for once it is known that it can, unless another was chosen meanwhile. */
async function opens(can: Promise<boolean>, toast: ToastState, open: () => unknown): Promise<boolean> {
	const turn = ++asked;
	pageAsked.waiting = true;
	try {
		const answer = await can;
		if (turn !== asked) return false;
		if (answer) await open();
		else sayNoNetwork(toast);
		return answer;
	} finally {
		if (turn === asked) pageAsked.waiting = false;
	}
}

/** Opens a page of the app. False when it does not open, and the one on screen stays. */
export async function openPage(href: string, toast: ToastState): Promise<boolean> {
	// A page that the server refuses, or fails to draw, opens: it says why.
	const ready = preloadData(href).then(({ type }) => type !== 'error' || serverAnswers());
	return opens(ready, toast, () => goto(href, { replace: new URL(href, location.href).href === location.href }));
}

/**
 * For a click on a link that leaves the app: the page goes once the network is known to be
 * there. Without it, the guest list would give way to the browser's error page. A click that
 * opens the link elsewhere is left to the browser.
 */
export function leaveApp(event: MouseEvent, toast: ToastState): void {
	if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	event.preventDefault();
	const { href } = event.currentTarget as HTMLAnchorElement;
	void opens(serverAnswers(), toast, () => location.assign(href));
}

/** Reads the page on screen again, once the server has answered. False when its data does not come. */
export async function readPage(): Promise<boolean> {
	const read = await readAgain();
	if (!read) markOffline();
	return read;
}

/**
 * Reads the page again. When the server does not answer, what is on screen stays. It stays
 * too when `keep` says so once the answer is there: the answer can be long to come.
 */
export async function refreshPage(toast?: ToastState, keep?: () => boolean): Promise<void> {
	const answers = await serverAnswers();
	if (answers && keep?.()) return;
	const read = answers && (await readPage());
	if (!read && toast) sayNoNetwork(toast);
}

/** Back, or forward, once the server has answered: this time it is let through. */
let going = false;

async function go(delta: number, toast: ToastState) {
	const moved = () => new Promise((resolve) => addEventListener('popstate', resolve, { once: true }));
	// Cancelled, SvelteKit first returns to the page on screen.
	const returned = moved();
	await opens(serverAnswers(), toast, async () => {
		await returned;
		going = true;
		history.go(delta);
		await moved();
	});
}

/** For `beforeNavigate`: a link, and Back, leave the page on screen once the next one can open. */
export function getReadyFirst(navigation: BeforeNavigate, toast: ToastState) {
	if (navigation.willUnload || !navigation.to) return;

	if (navigation.type === 'link') {
		navigation.cancel();
		openPage(navigation.to.url.href, toast);
	} else if (navigation.type === 'popstate' && !going) {
		navigation.cancel();
		go(navigation.delta, toast);
	} else {
		going = false;
	}
}

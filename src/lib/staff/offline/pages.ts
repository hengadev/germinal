/**
 * Changing page in the Staff app, or reading the page again, without losing the one on
 * screen. When the data of a page does not come, SvelteKit puts an error page in its place:
 * at the door, the guest list would go with it. So the answer comes first, then the change.
 */
import { goto, preloadData, refreshAll, type BeforeNavigate } from '$app/navigation';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';
import { markOffline, markOnline } from './online-state.svelte.ts';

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

/** Whether the page asked for opens now, once it is known that it can. */
async function opens(can: Promise<boolean>, toast: ToastState): Promise<boolean> {
	const turn = ++asked;
	const answer = await can;
	if (turn !== asked) return false;
	if (!answer) sayNoNetwork(toast);
	return answer;
}

/** Opens a page of the app. False when it does not open, and the one on screen stays. */
export async function openPage(href: string, toast: ToastState): Promise<boolean> {
	// A page that the server refuses, or fails to draw, opens: it says why.
	const ready = preloadData(href).then(({ type }) => type !== 'error' || serverAnswers());
	if (!(await opens(ready, toast))) return false;
	await goto(href, { replace: new URL(href, location.href).href === location.href });
	return true;
}

/** The readings under way: each one is told when its data does not come. */
const readings = new Set<() => void>();
let guarded: typeof fetch | null = null;

/**
 * A weak network also drops between two answers. SvelteKit asks for the data of a page through
 * `window.fetch`, so that others can step in: while the page on screen is read again, either
 * its data comes whole, or the request stays without an answer and nothing on screen changes.
 */
function guardData() {
	if (window.fetch === guarded) return;
	const { fetch } = window;
	window.fetch = guarded = async (...request) => {
		const { pathname } = new URL(request[0] instanceof Request ? request[0].url : request[0], location.href);
		if (readings.size === 0 || pathname !== `${location.pathname}/__data.json`) return fetch(...request);
		const answer = await fetch(...request)
			.then(async (answer) => answer.status < 500 && new Response(await answer.arrayBuffer(), answer))
			.catch(() => false as const);
		if (answer) return answer;
		markOffline();
		for (const lost of readings) lost();
		return new Promise<never>(() => {});
	};
}

/** Reads the page on screen again, once the server has answered. False when its data does not come. */
export async function readPage(): Promise<boolean> {
	guardData();
	let lost!: () => void;
	const cut = new Promise<boolean>((resolve) => (lost = () => resolve(false)));
	readings.add(lost);
	try {
		return await Promise.race([refreshAll().then(() => true), cut]);
	} finally {
		readings.delete(lost);
	}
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
	// Cancelled, SvelteKit first returns to the page on screen.
	const returned = new Promise((resolve) => addEventListener('popstate', resolve, { once: true }));
	if (!(await opens(serverAnswers(), toast))) return;
	await returned;
	going = true;
	history.go(delta);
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

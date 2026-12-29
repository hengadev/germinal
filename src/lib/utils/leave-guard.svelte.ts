/**
 * Leaving with unsaved text asks first: `LeaveDialog` for a move inside the app, the
 * browser's own question to close or reload the tab, a new version of the app included.
 */
import { browser } from '$app/env';
import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
import type { BeforeNavigate } from '$app/navigation';
import { differsOnlyByHash } from '#lib/utils/editor-tab.ts';

// An address or a phone number opens another app, and the page stays: the browser says all the
// same, just after the click, that it is being left.
let openingApp = false;
if (browser) {
	document.addEventListener(
		'click',
		({ target }) => {
			const link = target instanceof Element && target.closest<HTMLAnchorElement>('a[href]');
			if (!link || !['mailto:', 'tel:'].includes(link.protocol)) return;
			openingApp = true;
			setTimeout(() => (openingApp = false), 1000);
		},
		true
	);
}

export function createLeaveGuard() {
	let asking = $state(false);
	let pending: (() => void) | null = null;
	let leaving = false;

	afterNavigate(() => {
		leaving = false;
	});

	return {
		/** A move is being made that was already agreed to. */
		get leaving() {
			return leaving;
		},
		get asking() {
			return asking;
		},
		set asking(open: boolean) {
			asking = open;
		},
		/**
		 * Stops a move, kept to be made later. False when it closes or reloads the tab, or
		 * leaves the site: the browser asks by itself, and nothing is left to do.
		 */
		hold(navigation: BeforeNavigate): boolean {
			if (navigation.type === 'leave' || !navigation.to) {
				if (!openingApp) navigation.cancel();
				return false;
			}
			navigation.cancel();
			const { url } = navigation.to;
			const { type, willUnload } = navigation;
			// Only a back/forward move has a delta (SvelteKit 3).
			const delta = navigation.type === 'popstate' ? navigation.delta : undefined;
			pending = () => {
				leaving = true;
				if (type === 'popstate' && delta) history.go(delta);
				else if (willUnload) location.assign(url);
				else void goto(url).finally(() => (leaving = false));
			};
			return true;
		},
		ask() {
			asking = true;
		},
		stay() {
			pending = null;
			asking = false;
		},
		leave() {
			const proceed = pending;
			pending = null;
			asking = false;
			proceed?.();
		},
	};
}

export type LeaveGuard = ReturnType<typeof createLeaveGuard>;

/** The guard of a form that is saved with a button. */
export function guardForm(isDirty: () => boolean): LeaveGuard {
	const guard = createLeaveGuard();
	beforeNavigate((navigation) => {
		if (guard.leaving || differsOnlyByHash(navigation.from?.url, navigation.to?.url)) return;
		if (isDirty() && guard.hold(navigation)) guard.ask();
	});
	return guard;
}

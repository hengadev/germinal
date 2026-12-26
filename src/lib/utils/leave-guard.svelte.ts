/**
 * Leaving with unsaved text asks first: `LeaveDialog` for a move inside the app, the
 * browser's own question to close or reload the tab, a new version of the app included.
 */
import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
import type { BeforeNavigate } from '$app/navigation';
import { inSight } from '#lib/actions/hold-tab.ts';
import { differsOnlyByHash } from '#lib/utils/editor-tab.ts';

// Shared by the two copies of a page: once one has been told to leave, the other lets go too.
let leaving = false;

export function createLeaveGuard() {
	let asking = $state(false);
	let pending: (() => void) | null = null;
	let place: Element | null = null;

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
		/** Where the question is drawn in this copy of the page. */
		drawnAt(element: Element) {
			place = element;
		},
		/**
		 * Stops a move, kept to be made later. False when it closes or reloads the tab, or
		 * leaves the site: the browser asks by itself, and nothing is left to do.
		 */
		hold(navigation: BeforeNavigate): boolean {
			navigation.cancel();
			if (navigation.type === 'leave' || !navigation.to) return false;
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
		/** Only the copy of the page on screen asks: a question nobody sees cannot be answered. */
		ask() {
			if (!place || inSight(place)) asking = true;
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

/** The forms of the pages on screen: text typed in one copy of a page is asked about by the other. */
const forms = new Set<() => boolean>();

/** The guard of a form that is saved with a button. */
export function guardForm(isDirty: () => boolean): LeaveGuard {
	const guard = createLeaveGuard();
	$effect(() => {
		forms.add(isDirty);
		return () => forms.delete(isDirty);
	});
	beforeNavigate((navigation) => {
		if (guard.leaving || differsOnlyByHash(navigation.from?.url, navigation.to?.url)) return;
		if (![...forms].some((dirty) => dirty())) return;
		if (guard.hold(navigation)) guard.ask();
	});
	return guard;
}

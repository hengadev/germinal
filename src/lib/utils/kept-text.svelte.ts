/**
 * What was typed in a window, kept while the tab stays open: a window closed by accident
 * costs nothing. One object per key, which the two copies of a page share. In memory only,
 * never in storage: a gift card code is money, a message is personal.
 */
import { browser } from '$app/env';
import { page } from '$app/state';

const kept = new Map<string, { typed: object; blank: () => object }>();

/** A session can end with the tab still open: someone else who signs in finds nothing. */
const own = (key: string) => `${page.data.user?.id}:${key}`;

export function keptText<T extends object>(key: string, blank: () => T): T {
	if (!browser) return blank();
	let entry = kept.get(own(key));
	if (!entry) {
		const typed = $state(blank());
		entry = { typed, blank };
		kept.set(own(key), entry);
	}
	return entry.typed as T;
}

const empty = (entry?: { typed: object; blank: () => object }) => entry && Object.assign(entry.typed, entry.blank());

/** After « Annuler », or a success. */
export function emptyKeptText(key: string) {
	empty(kept.get(own(key)));
}

/** Emptied where they are: a sheet may still hold its own. */
export function forgetKeptText() {
	kept.forEach(empty);
}

// A sign-out leaves the page, which the browser may still bring back with « Retour ».
if (browser) addEventListener('pagehide', forgetKeptText);

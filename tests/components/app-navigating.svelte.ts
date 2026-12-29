/** The change of page under way, as `$app/state` gives it: all of it is null when there is none. */
interface Navigating {
	to: { url: URL } | null;
	type: string | null;
	willUnload: boolean | null;
}

const NONE: Navigating = { to: null, type: null, willUnload: null };

export const navigating = $state<Navigating>({ ...NONE });

/** A change of page starts (`changePage`). */
export function start(to: URL, type: string, willUnload: boolean) {
	Object.assign(navigating, { to: { url: to }, type, willUnload });
}

/** The page is there, or it was given up. */
export function settle() {
	Object.assign(navigating, NONE);
}

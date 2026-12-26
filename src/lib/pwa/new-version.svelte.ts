/**
 * A new version of the site has taken over. The open page keeps running the old one until it
 * is left, or until someone asks: loading it again by itself would lose what is being typed.
 */
export const newVersion = $state({ ready: false });

let held = 0;
let reloading = false;

export function versionReady() {
	newVersion.ready = true;
}

export function reloadForNewVersion() {
	reloading = true;
	location.reload();
}

/** A page loaded again on the spot has not been left: nothing has to be tidied up behind it. */
export const isReloading = () => reloading;

/** Once another page has opened: the previous one is left, the new version can come. */
export function reloadIfReady() {
	// Without a network, the reload would put the offline page in place of this one.
	if (newVersion.ready && held === 0 && navigator.onLine) reloadForNewVersion();
}

/**
 * For a change of page followed at once by something to type in, or to read: a sheet, the
 * search field. Loaded again, the page would lose it. The new version waits for the next one.
 */
export async function withoutReload<T>(change: () => Promise<T>): Promise<T> {
	held++;
	try {
		return await change();
	} finally {
		held--;
	}
}

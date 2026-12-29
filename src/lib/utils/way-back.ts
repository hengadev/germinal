/**
 * Where « ← Retour » may lead. `history.length` says nothing of what is behind, so each page of
 * the app is noted at its place in the history, as SvelteKit numbers it. A page opened from an
 * email or in a new tab has none noted before it; a reload keeps them.
 */
const KEY = 'germinal:way-back';
/** Where SvelteKit keeps that number in `history.state` (its client's constants). */
export const HISTORY_METADATA = 'sveltekit:metadata';

const place = (): number => history.state?.[HISTORY_METADATA]?.historyIndex ?? 0;

const noted = (): Record<string, string> => JSON.parse(sessionStorage.getItem(KEY) ?? '{}');

/** To be called each time a page is there. Only the Admin's are named: an address of the public
 * site can hold the key of a Ticket. */
export function notePage(): void {
	const at = place();
	if (!at) return;
	const path = location.pathname;
	sessionStorage.setItem(KEY, JSON.stringify({ ...noted(), [at]: path.startsWith('/admin') ? path : '' }));
}

/**
 * How many steps back lead to the page of the Admin one came from, 0 when there is none: going
 * further would leave the app. The entries of the page on screen itself are stepped over.
 */
export function stepsBack(): number {
	const at = place();
	if (!at) return 0;
	const pages = noted();
	let before = at - 1;
	while (pages[before] === location.pathname) before--;
	return pages[before] ? at - before : 0;
}

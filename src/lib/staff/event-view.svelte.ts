/**
 * How the event page was left: the search, the « À régler » filter and the place in each tab, kept while the tabs
 * come and go, and for a Back or a reload. The tab, the meal and the hour are in the address.
 * The search is not: a guest's name would stay in the history and in the server's logs.
 */
import { browser } from '$app/env';
import { page } from '$app/state';

const KEY = 'germinal:staff-event-view';

export const eventView = $state({
	/** The Event and the Day that this belongs to. */
	of: '',
	query: '',
	/** Arrivées shows only the parties that owe something. */
	due: false,
	/** How far down each tab was. */
	places: {} as Record<string, number>
});

/**
 * The address on screen. `page.url` does not follow an address changed without loading a
 * page, which is how the tabs, the meal and the hour write theirs.
 */
export function address(): URL {
	return new URL(browser ? location.href : page.url.href);
}

/** Shows what was kept for this Event and this Day; of another one, nothing stays. */
export function openEventView(eventId: string, day: string | null): void {
	const of = `${eventId} ${day}`;
	if (eventView.of === of) return;
	const stored = sessionStorage.getItem(KEY);
	const kept = stored ? (JSON.parse(stored) as typeof eventView) : null;
	Object.assign(eventView, { due: false }, kept?.of === of ? kept : { of, query: '', places: {} });
}

/** For the reload, or the Back, that may come. */
export function keepEventView(): void {
	sessionStorage.setItem(KEY, JSON.stringify(eventView));
}

/** The page is opened anew, or the session ends. */
export function forgetEventView(): void {
	eventView.query = '';
	eventView.due = false;
	eventView.places = {};
	sessionStorage.removeItem(KEY);
}

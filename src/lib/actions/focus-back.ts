/**
 * Where the keyboard goes once what had it is gone: a sheet closed, a card drawn again, a
 * button replaced. It never scrolls the page, `takeInRow` apart, and on a phone it never
 * reaches a field, which would bring up the keyboard of the screen.
 */
import { tick } from 'svelte';

/** The header and the bar of a phone, and the sidebar of a computer, are always in the page: the ones not displayed cannot take the focus. */
export function inSight(element: Element): boolean {
	for (let at: Element | null = element; at; at = at.parentElement) {
		if (getComputedStyle(at).display === 'none') return false;
	}
	return true;
}

/** On its way out: Svelte keeps it on screen, inert, for as long as it takes to leave. */
function leaving(element: Element): boolean {
	for (let at: Element | null = element; at; at = at.parentElement) {
		if ((at as HTMLElement).inert) return true;
	}
	return false;
}

/** Folded away with the arrivals. */
function folded(element: Element): boolean {
	const closed = element.closest('details:not([open])');
	return Boolean(closed) && !(element.tagName === 'SUMMARY' && element.parentElement === closed);
}

/** Whether the keyboard can be on it, and be seen there. */
function canHold(element: Element): boolean {
	return (
		element.isConnected &&
		!element.matches(':disabled') &&
		!folded(element) &&
		!leaving(element) &&
		getComputedStyle(element).visibility !== 'hidden' &&
		inSight(element)
	);
}

const isField = (element: Element) =>
	element.matches('textarea, input:not([type="button"], [type="submit"], [type="checkbox"], [type="radio"])');
/** With a mouse and keys: a field given the focus brings nothing up on screen. */
const isComputer = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true;

/** Gives the keyboard to an element, if it can have it now. */
export function take(element: Element | null | undefined): boolean {
	if (!(element instanceof HTMLElement) || !canHold(element) || (isField(element) && !isComputer())) return false;
	element.focus({ preventScroll: true });
	return document.activeElement === element;
}

/** The same for what Tab does not stop at: a card, a title. */
export function takeAt(element: HTMLElement): boolean {
	if (!element.hasAttribute('tabindex')) element.setAttribute('tabindex', '-1');
	return take(element);
}

/**
 * The same for a button of a row, or of a card, once the form opened under it is closed: from
 * the end of a long form, a phone would otherwise be left far below the row it was about.
 */
export function takeInRow(button: Element | null | undefined): boolean {
	if (!take(button)) return false;
	button!.closest('tr, article')?.scrollIntoView?.({ block: 'nearest' });
	return true;
}

/** Whether the keyboard is nowhere: on nothing, on what is leaving the screen, or still in `within`. */
export function isAdrift(within?: Node | null): boolean {
	const at = document.activeElement;
	return !at || at === document.body || Boolean(within?.contains(at)) || !canHold(at);
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];

/** Nothing closer makes sense: the search of the list on a computer, else the title of the page. */
export function focusPage(): void {
	if (all('#arrivees-search').some(take)) return;
	if (!all('main h1').some(takeAt)) all('h1').some(takeAt);
}

/** A party's card as it is now on screen: it may have been drawn again, or be on its way out. */
const cardsOf = (partyId: string) => all(`[data-party-id="${partyId}"]`).filter(canHold);

/** The keyboard on the first of `targets` that a party's card has. False when it has none. */
export function takeOnCard(partyId: string, ...targets: string[]): boolean {
	const cards = cardsOf(partyId);
	return targets.some((target) => cards.some((card) => take(card.querySelector(target))));
}

/** The same, else on the card itself. False when the card has left. */
export function focusParty(partyId: string, ...targets: string[]): boolean {
	return takeOnCard(partyId, ...targets) || cardsOf(partyId).some(takeAt);
}

/**
 * A button of a row, to come back to once what it asked for is done: itself, else the same
 * button (`data-asks`) of the row that took its place, else the page. In a list whose rows hold
 * their actions together (`data-row-actions`), the first button of the row that took its place.
 */
export function rowButton(button: HTMLElement): () => void {
	const own = button.closest<HTMLElement>('[data-row-actions]');
	const kind = own?.dataset.rowActions ?? button.dataset.asks;
	const rows = () =>
		kind ? all(own ? `[data-row-actions="${kind}"]` : `[data-asks="${kind}"]`).filter(inSight) : [];
	const at = rows().indexOf(own ?? button);
	return () => {
		if (take(button)) return;
		const left = rows();
		const next = left[Math.min(Math.max(at, 0), left.length - 1)];
		if (!take(own ? next?.querySelector('button, a') : next)) focusPage();
	};
}

/** What tells the same button on a card that is drawn again. */
const MARKS = ['data-party-menu', 'data-admit', 'data-settle', 'data-unsettle', 'data-action'];

export interface Place {
	element: HTMLElement;
	partyId?: string;
	/** The same button on the party's card, should the card be drawn again. */
	targets: string[];
}

/** Where the keyboard is, to come back to. Null when it is nowhere. */
export function placeOf(element: Element | null = document.activeElement): Place | null {
	if (!(element instanceof HTMLElement) || element === document.body) return null;
	const partyId = element.closest<HTMLElement>('[data-party-id]')?.dataset.partyId;
	const mark = MARKS.find((name) => element.hasAttribute(name));
	const own = mark && (element.getAttribute(mark) ? `[${mark}="${element.getAttribute(mark)}"]` : `[${mark}]`);
	return { element, partyId, targets: own ? [own, '[data-party-menu]'] : [] };
}

/** Back to that place, or to the nearest thing that makes sense. */
export function goBack(place: Place): void {
	if (take(place.element)) return;
	if (place.partyId && focusParty(place.partyId, ...place.targets)) return;
	focusPage();
}

/**
 * After what a card asked of the server: the button that asked is often gone, and the keyboard
 * with it. It goes on from the same card, unless it has moved elsewhere meanwhile.
 */
export async function followParty(partyId: string, card: Node | null, ...targets: string[]): Promise<void> {
	await tick();
	if (isAdrift(card) && !focusParty(partyId, ...targets)) focusPage();
}

/**
 * Reading the list again draws some cards anew and takes others away: the keyboard stays with
 * the party. To be called before the list changes.
 */
export async function holdKeyboard(list: Element): Promise<void> {
	const place = list.contains(document.activeElement) ? placeOf() : null;
	if (!place) return;
	await tick();
	if (isAdrift()) goBack(place);
}

/**
 * A menu's action, run once the menu has closed. The button of the menu gets the keyboard
 * first, so that what the action opens has somewhere to give it back.
 */
export function runFromMenu(event: Event, button: HTMLElement | null, run: () => void): void {
	event.preventDefault();
	button?.focus({ preventScroll: true });
	run();
}

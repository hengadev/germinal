import { tick } from 'svelte';
import { takeAt } from '#lib/actions/focus-back.ts';
import { isStill, motion } from '../motion.ts';

/** What scrolls around an element: the middle of the layout on a phone, the window on a computer. */
export function scrollerOf(el: Element): Element {
	const main = el.closest('main');
	return main && /auto|scroll/.test(getComputedStyle(main).overflowY) ? main : document.documentElement;
}

/**
 * Brings a party's card into sight, out of the fold of the arrivals if it is there, and puts
 * the keyboard on it. Scrolled by hand: the tab may still be sliding in, and only the height
 * must move.
 */
export function showCard(list: HTMLElement, partyId: string): void {
	const card = list.querySelector(`[data-party-id="${partyId}"]`);
	if (!card) return;
	const fold = card.closest('details');
	if (fold) fold.open = true;
	putInSight(card);
	takeAt(card as HTMLElement);
}

/** A third of the way down, under what stays at the top of the list. */
function putInSight(card: Element): void {
	scrollerOf(card).scrollTop += card.getBoundingClientRect().top - innerHeight / 3;
}

/**
 * With keys, the card that has just got the keyboard is seen: the next Enter acts on it. A
 * finger has no use for it, and the page stays still.
 */
export async function showKeyboard(): Promise<void> {
	// Once the list has closed up.
	await new Promise((done) => setTimeout(done, motion(200)));
	const at = document.activeElement;
	const card = at?.matches(':focus-visible') && at.closest('[data-party-id]');
	if (!card) return;
	const edge = card.closest('[data-arrivals]')?.querySelector('[data-bar]')?.getBoundingClientRect().bottom ?? 0;
	const { top, bottom } = card.getBoundingClientRect();
	if (top < edge || bottom > innerHeight) putInSight(card);
}

/**
 * The list is read again by itself, and the parties that colleagues let in leave it: the card
 * under the thumb stays there. Some browsers do it alone, an iPhone does not. To be called
 * before the list changes; `bar` is what covers the top of it.
 */
export async function holdPlace(list: HTMLElement, bar: HTMLElement): Promise<void> {
	// The page is drawn twice: the copy that is not displayed has no place to hold.
	if (!isStill() || list.getClientRects().length === 0) return;
	const edge = bar.getBoundingClientRect().bottom;
	const onScreen = [...list.querySelectorAll('[data-party]')]
		.map((card) => ({ card, at: card.getBoundingClientRect() }))
		.filter(({ at }) => at.bottom > edge);
	await tick();
	const kept = onScreen.find(({ card }) => card.isConnected);
	if (kept) scrollerOf(list).scrollTop += kept.card.getBoundingClientRect().top - kept.at.top;
}

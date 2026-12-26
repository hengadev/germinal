import { tick } from 'svelte';
import { isStill } from '../motion.ts';

/** What scrolls around an element: the middle of the layout on a phone, the window on a computer. */
export function scrollerOf(el: Element): Element {
	const main = el.closest('main');
	return main && /auto|scroll/.test(getComputedStyle(main).overflowY) ? main : document.documentElement;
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

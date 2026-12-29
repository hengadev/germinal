/**
 * What the bars that stick to the bottom of a page take of the screen, so that messages show
 * above them: « Enregistrer » of an Event, the button of a talent on a phone. Measured, not
 * guessed: a bar grows with what it says, and is not always stuck.
 */
import { untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

const bars = new SvelteMap<Element, number>();

/** From the bottom of the screen up to the top of the highest bar, in pixels. 0 without one. */
export const takenByBars = () => Math.max(0, ...bars.values());

/** For the bar itself: `{@attach raisesToasts}`. */
export function raisesToasts(bar: HTMLElement) {
	const measure = () =>
		untrack(() => {
			const { top, height } = bar.getBoundingClientRect();
			// Scrolled to the upper half of the screen, or out of it, it is in nobody's way.
			const low = height > 0 && top >= window.innerHeight / 2 && top < window.innerHeight;
			const taken = low ? Math.ceil(window.innerHeight - top) : 0;
			if (bars.get(bar) !== taken) bars.set(bar, taken);
		});

	// The bar grows and shrinks; what is above it too, which moves it without a scroll.
	const sizes = new ResizeObserver(measure);
	sizes.observe(bar);
	if (bar.parentElement) sizes.observe(bar.parentElement);
	// On a phone the page scrolls in <main>, on a computer in the window: `capture` hears both.
	window.addEventListener('scroll', measure, { capture: true, passive: true });
	window.addEventListener('resize', measure);
	measure();

	return () => {
		sizes.disconnect();
		window.removeEventListener('scroll', measure, { capture: true });
		window.removeEventListener('resize', measure);
		untrack(() => bars.delete(bar));
	};
}

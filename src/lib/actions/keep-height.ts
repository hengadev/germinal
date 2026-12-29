/**
 * What scrolls changes with the size of the window, for `<main>` in Admin and Staff: itself
 * below 1024 px, between the header and the bottom bar; the window above, beside the menu.
 */
import { tick } from 'svelte';
import { on } from 'svelte/events';

/** The `lg` of the layouts. In rem, like Tailwind's: the text size chosen in the browser moves both. */
const WIDE = '(min-width: 64rem)';

/** Turning a tablet leaves the page at about the same height, whichever of the two scrolls. */
export function keepHeight(main: HTMLElement) {
	const query = window.matchMedia(WIDE);
	let wide = query.matches;
	const now = () => (wide ? window.scrollY : main.scrollTop);
	let height = now();

	// Too late to be read once the size has changed: what scrolled before is back at its top,
	// and may say so before the change itself is known.
	const remember = () => {
		if (query.matches === wide) height = now();
	};

	const change = async () => {
		wide = query.matches;
		const kept = height;
		await tick();
		if (wide) window.scrollTo({ top: kept, behavior: 'instant' });
		// Even at 0: a browser may have kept the height that <main> had the last time it scrolled.
		else main.scrollTop = kept;
	};

	const stops = [on(main, 'scroll', remember, { passive: true }), on(window, 'scroll', remember, { passive: true })];
	query.addEventListener('change', change);
	return () => {
		stops.forEach((stop) => stop());
		query.removeEventListener('change', change);
	};
}

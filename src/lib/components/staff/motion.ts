/**
 * Motion in the Staff portal (issue 033): every animation goes through
 * these helpers so that `prefers-reduced-motion: reduce` turns them all
 * off at once — a duration of 0 makes Svelte transitions and
 * `animate:flip` no-ops.
 */
import { cubicOut } from 'svelte/easing';

export function prefersReducedMotion(): boolean {
	return (
		typeof window !== 'undefined' &&
		window.matchMedia('(prefers-reduced-motion: reduce)').matches
	);
}

let still = 0;

/** Whether the page changes by itself, for what colleagues did. */
export const isStill = () => still > 0;

/** For a change that nobody on this phone asked for: it takes its place at once, without motion. */
export async function withoutMotion<T>(change: () => Promise<T>): Promise<T> {
	still++;
	try {
		return await change();
	} finally {
		// Svelte asks for the durations while it draws the change, before anything else runs.
		setTimeout(() => still--);
	}
}

/** The duration to use, 0 when reduced motion is on. At most 250 ms. */
export function motion(duration = 200): number {
	return isStill() || prefersReducedMotion() ? 0 : Math.min(duration, 250);
}

/**
 * The delay before item `index` of a list fades in, so the list reveals
 * with a short stagger. Only the first `max` items are staggered.
 */
export function stagger(index: number, step = 40, max = 6): number {
	return prefersReducedMotion() ? 0 : Math.min(index, max - 1) * step;
}

/**
 * A list item's fade-in on the page's first load. A CSS animation, not a
 * Svelte transition: local intros don't play when the page first mounts.
 * Reduced motion skips it (motion-safe).
 */
export const REVEAL = 'motion-safe:animate-fade-in [animation-fill-mode:both]';

export { cubicOut };

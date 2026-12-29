/**
 * A line of tabs longer than the screen: the open one comes into view, and an edge fades
 * where more tabs are hidden.
 *
 * `{@attach followsTab(() => tabEls[activeTab])}` goes on the box that slides, which must be
 * `relative` and hold the list of tabs as its first child. Only this box is moved, never the page:
 * `scrollIntoView` would move both. The box then carries `data-more="start"`, `"end"` or
 * `"both"`, which `src/app.css` draws as a fade.
 */

/** What is kept between the open tab and an edge: the fade, and enough of the next tab to see it. */
const EDGE = 48;

/** Where the box has to be for a tab to be whole and out of the fade; as little as possible from where it is. */
export function placeFor(tab: { start: number; width: number }, box: { at: number; width: number }): number {
	const first = tab.start - EDGE;
	const last = tab.start + tab.width + EDGE - box.width;
	// Too wide for both: its beginning is what is read.
	if (box.at > first || last > first) return Math.max(0, first);
	return Math.max(box.at, last, 0);
}

export function followsTab(open: () => HTMLElement | null | undefined) {
	return (box: HTMLElement) => {
		let placed = 0;

		function mark() {
			// Half pixels: a box at its end may be a fraction away from it.
			const start = box.scrollLeft > 1;
			const end = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
			const more = start && end ? 'both' : start ? 'start' : end ? 'end' : null;
			if (more) box.dataset.more = more;
			else delete box.dataset.more;
		}

		function bring() {
			const tab = open();
			if (!tab) return;
			box.scrollLeft = placeFor(
				{ start: tab.offsetLeft, width: tab.offsetWidth },
				{ at: box.scrollLeft, width: box.clientWidth }
			);
			placed = box.scrollLeft;
			mark();
		}

		$effect(bring);

		// The phone turned on its side: the open tab is looked for again. The tabs themselves get
		// wider with their font or their marks: only if nobody has moved the line since, or it would
		// slide back under a finger.
		const sizes = new ResizeObserver((changes) => {
			const turned = changes.some(({ target }) => target === box);
			if (turned || Math.abs(box.scrollLeft - placed) < 1) bring();
			mark();
		});
		sizes.observe(box);
		if (box.firstElementChild) sizes.observe(box.firstElementChild);

		box.addEventListener('scroll', mark, { passive: true });
		return () => {
			sizes.disconnect();
			box.removeEventListener('scroll', mark);
		};
	};
}

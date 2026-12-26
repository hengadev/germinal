/**
 * Keeps Tab inside a window: from its last field to its first, and the other way with Shift.
 * An attachment, to put on the window while it is open: `{@attach holdTab}` on a sheet drawn
 * only when open, `{@attach isOpen && holdTab}` on a window that stays in the page.
 */

/** The open windows, the last one opened at the end: only the top one holds Tab. */
const windows: HTMLElement[] = [];

const FOCUSABLE =
	'a[href], area[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';

/** Menus and calendars are drawn outside their window, and handle Tab by themselves. */
const OUTSIDE_PART = '[data-bits-floating-content-wrapper], [data-popover-content], [data-dropdown-menu-content], [role="menu"]';

/** The pages are drawn twice: nothing in the copy that is put away can take the focus. */
export function inSight(element: Element): boolean {
	for (let at: Element | null = element; at; at = at.parentElement) {
		if (getComputedStyle(at).display === 'none') return false;
	}
	return true;
}

function focusable(element: HTMLElement): boolean {
	if (element.matches(':disabled') || element.getAttribute('tabindex') === '-1') return false;
	if (element instanceof HTMLInputElement && element.type === 'hidden') return false;
	const closed = element.closest('details:not([open])');
	if (closed && !(element.tagName === 'SUMMARY' && element.parentElement === closed)) return false;
	return !element.closest('[inert]') && getComputedStyle(element).visibility !== 'hidden' && inSight(element);
}

/** What Tab stops at, in order. A group of radio buttons is a single stop. */
function stopsOf(node: HTMLElement): HTMLElement[][] {
	const stops: HTMLElement[][] = [];
	const groups = new Map<HTMLFormElement | null, Map<string, HTMLElement[]>>();
	for (const element of node.querySelectorAll<HTMLElement>(FOCUSABLE)) {
		if (!focusable(element)) continue;
		if (!(element instanceof HTMLInputElement) || element.type !== 'radio' || !element.name) {
			stops.push([element]);
			continue;
		}
		const names = groups.get(element.form) ?? new Map<string, HTMLElement[]>();
		groups.set(element.form, names);
		const group = names.get(element.name);
		if (group) group.push(element);
		else {
			names.set(element.name, [element]);
			stops.push(names.get(element.name)!);
		}
	}
	return stops;
}

/** Where the focus lands on a stop: in a group, the button that is picked. */
const entry = (stop: HTMLElement[], backwards: boolean) =>
	stop.find((element) => (element as HTMLInputElement).checked) ?? stop[backwards ? stop.length - 1 : 0];

function holdKey(event: KeyboardEvent) {
	if (event.key !== 'Tab' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
	const node = windows.findLast(inSight);
	if (!node) return;
	const backwards = event.shiftKey;
	const active = document.activeElement;
	const inside = active !== null && node.contains(active);
	if (!inside && active?.closest(OUTSIDE_PART)) return;

	const stops = stopsOf(node);
	// The browser does the move, as long as there is somewhere to go in the window.
	const beyond = backwards ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
	const more =
		inside && stops.some((stop) => !stop.includes(active as HTMLElement) && active!.compareDocumentPosition(stop[0]) & beyond);
	if (more) return;

	event.preventDefault();
	const next = stops[backwards ? stops.length - 1 : 0];
	(next ? entry(next, backwards) : node).focus();
}

export function holdTab(node: HTMLElement) {
	// Before anything in the page, which may stop the key on its way.
	if (windows.length === 0) document.addEventListener('keydown', holdKey, true);
	windows.push(node);
	return () => {
		windows.splice(windows.indexOf(node), 1);
		if (windows.length === 0) document.removeEventListener('keydown', holdKey, true);
	};
}

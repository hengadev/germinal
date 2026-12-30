/**
 * The keyboard and a window: Tab stays in it, and it hears Escape. Attachments, to put on the window while it is open:
 * `{@attach holdTab}` on a sheet drawn only when open keeps Tab inside it, and gives the
 * keyboard back to the button that opened it once it closes. A window that gives it back by
 * itself takes `trapTab` alone: `{@attach isOpen && trapTab}`.
 */
import { goBack, inSight, isAdrift, placeOf, take } from './focus-back.ts';

/** The open windows, the last one opened at the end: only the top one holds Tab. */
const windows: HTMLElement[] = [];

const FOCUSABLE =
	'a[href], area[href], button, input, select, textarea, summary, iframe, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';

/** Menus and calendars are drawn outside their window, and handle Tab by themselves. */
const OUTSIDE_PART = '[data-bits-floating-content-wrapper], [data-popover-content], [data-dropdown-menu-content], [role="menu"]';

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

/**
 * A window hears Escape while the keyboard is in it. A tap on an empty part of it, or a button
 * that is greyed while it sends, leaves the keyboard on nothing: the top window is told all the same.
 */
function escapeFromNowhere(event: KeyboardEvent) {
	if (event.target !== document.body && event.target !== document.documentElement) return;
	const node = windows.findLast(inSight);
	if (!node) return;
	event.preventDefault();
	event.stopPropagation();
	node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
}

function holdKey(event: KeyboardEvent) {
	if (event.key === 'Escape') return escapeFromNowhere(event);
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

/** From its last field to its first, and the other way with Shift. */
export function trapTab(node: HTMLElement) {
	// Before anything in the page, which may stop the key on its way.
	if (windows.length === 0) document.addEventListener('keydown', holdKey, true);
	windows.push(node);
	return () => {
		windows.splice(windows.indexOf(node), 1);
		if (windows.length === 0) document.removeEventListener('keydown', holdKey, true);
	};
}

export function holdTab(node: HTMLElement) {
	const at = document.activeElement;
	const from = node.contains(at) ? null : placeOf(at);
	const release = trapTab(node);
	return () => {
		release();
		// Once the window is out of the page. The keyboard may have gone elsewhere of its own
		// meanwhile: another window, the card just shown.
		if (from) queueMicrotask(() => isAdrift(node) && goBack(from));
	};
}

/** For a window over a window: closed, the keyboard goes to a given button of the one below. */
export const holdTabAbove = (below: () => Element | null) => (node: HTMLElement) => {
	const release = trapTab(node);
	return () => {
		release();
		queueMicrotask(() => isAdrift(node) && take(below()));
	};
};

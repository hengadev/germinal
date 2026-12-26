import { fireEvent } from '@testing-library/svelte';

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select, textarea, [tabindex]';

/**
 * Presses Tab. The browser of the tests does not move the focus by itself: what a browser
 * would do, when the page lets the key through, is done here, over the whole document.
 */
export async function pressTab({ shift = false } = {}) {
	const from = document.activeElement ?? document.body;
	if (!(await fireEvent.keyDown(from, { key: 'Tab', shiftKey: shift }))) return;
	const all = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
		(element) => element.getAttribute('tabindex') !== '-1' && element !== from
	);
	const side = shift ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
	const beyond = all.filter((element) => from.compareDocumentPosition(element) & side);
	(shift ? beyond.at(-1) : beyond[0])?.focus();
}

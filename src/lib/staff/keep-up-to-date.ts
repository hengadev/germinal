/**
 * Several people work on the same Day, each with their own phone: the page on screen is read
 * again every thirty seconds, and as soon as the phone wakes up.
 */
import { queueState } from './offline/arrival-queue.svelte.ts';
import { onlineState } from './offline/online-state.svelte.ts';
import { refreshPage } from './offline/pages.ts';
import { withoutMotion } from '#lib/components/staff/motion.ts';

const EVERY = 30_000;

/**
 * Whether reading now would cost for nothing, disturb whoever is busy, or count twice the
 * arrivals that have not left the phone. Sheets and the scanner are dialogs, an open menu
 * is one to choose from, and the forms of the page say that they are busy.
 */
function inTheWay(): boolean {
	return (
		document.hidden ||
		// Without a network, the layout already asks whether it is back.
		!onlineState.online ||
		queueState.sending ||
		queueState.pending > queueState.failing ||
		document.querySelector('[role="dialog"], [role="menu"], [aria-busy="true"]') !== null
	);
}

/** Starts reading the page again; returns what stops it. */
export function keepUpToDate(): () => void {
	let lastRead = Date.now();

	function read() {
		if (inTheWay()) return;
		lastRead = Date.now();
		void withoutMotion(() => refreshPage(undefined, inTheWay));
	}

	// Looked at every second: what was held back leaves as soon as the way is clear.
	const timer = setInterval(() => Date.now() - lastRead >= EVERY && read(), 1_000);
	const woken = () => read();
	document.addEventListener('visibilitychange', woken);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', woken);
	};
}

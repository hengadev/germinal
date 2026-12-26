/**
 * The minute during which whoever has just settled a Balance may undo it. The server decides:
 * it says what is left of it each time the list is read, and here « Annuler » only goes away
 * by itself. The page is drawn twice, and a list has many cards: one timer for all of them,
 * which runs only while an « Annuler » is on screen.
 */
import { createSubscriber } from 'svelte/reactivity';
import type { DayGuestParty } from '#lib/server/services/day-guest-list.ts';

const everySecond = createSubscriber((update) => {
	const timer = setInterval(update, 1_000);
	return () => clearInterval(timer);
});

/** When it ends on this phone's clock, which may be wrong but moves on like the server's. */
const ends = new WeakMap<DayGuestParty, number>();

/** Whether this person may still undo what they have just settled. */
export function canUndoOwn(party: DayGuestParty): boolean {
	if (!party.ownUndoLeft) return false;
	// Kept from the first look: a card drawn again does not start the minute again.
	const end = ends.get(party) ?? Date.now() + party.ownUndoLeft;
	ends.set(party, end);
	if (Date.now() >= end) return false;
	everySecond();
	return true;
}

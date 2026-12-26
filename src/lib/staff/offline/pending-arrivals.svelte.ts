/**
 * The arrivals that wait on the phone, for the party cards: they show them on top of the
 * page's arrived counts, until they have left and the page has been read again.
 */
import type { ArrivalEntry } from './replay';

type Counted = Pick<ArrivalEntry, 'reservationId' | 'guests'>;

export const pendingArrivals = $state({ byId: {} as Record<string, Counted> });

/** Answered by the server, but not counted yet by the page on screen. */
const sent = new Set<string>();

/** What waits now, all accounts together: what no longer does has left, from this tab or another. */
export function countWaiting(waiting: ArrivalEntry[]): void {
	const ids = new Set(waiting.map((entry) => entry.clientId));
	for (const { clientId, reservationId, guests } of waiting) {
		pendingArrivals.byId[clientId] = { reservationId, guests };
		sent.delete(clientId);
	}
	for (const id of Object.keys(pendingArrivals.byId)) if (!ids.has(id)) sent.add(id);
}

/** The page has just been read, sometimes long after they were sent: its
 *  data now tells their truth. Entries still queued keep counting. */
export function settleSentArrivals(): void {
	for (const id of sent) delete pendingArrivals.byId[id];
	sent.clear();
}

/** How many of this Reservation's guests wait for the network. */
export function pendingArrivalsFor(reservationId: string): number {
	return Object.values(pendingArrivals.byId).reduce(
		(sum, arrival) => (arrival.reservationId === reservationId ? sum + arrival.guests : sum),
		0
	);
}

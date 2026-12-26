/**
 * Issue 061 — the arrivals queued offline, by Reservation: the party
 * cards show them on top of the page's arrived counts until the replay
 * succeeds and refreshAll() reloads the truth.
 */
import type { ArrivalEntry } from './replay';

export const pendingArrivals = $state({ byReservation: {} as Record<string, number> });

/** An arrival queued offline: it counts on screen straight away. */
export function addPendingArrival(reservationId: string, guests: number): void {
	pendingArrivals.byReservation[reservationId] =
		(pendingArrivals.byReservation[reservationId] ?? 0) + guests;
}

/** Answered by the server, but not counted yet by the page on screen. */
const sent = new Map<string, ArrivalEntry>();

/** The replay answered these entries (recorded, duplicate or refused). */
export function markArrivalsSent(entries: ArrivalEntry[]): void {
	for (const entry of entries) sent.set(entry.clientId, entry);
}

/** The page has just been read, sometimes long after they were sent: its
 *  data now tells their truth. Entries still queued keep counting. */
export function settleSentArrivals(): void {
	const entries = [...sent.values()];
	sent.clear();
	for (const { reservationId, guests } of entries) {
		const left = (pendingArrivals.byReservation[reservationId] ?? 0) - guests;
		if (left > 0) pendingArrivals.byReservation[reservationId] = left;
		else delete pendingArrivals.byReservation[reservationId];
	}
}

/** How many of this Reservation's guests wait for the network. */
export function pendingArrivalsFor(reservationId: string): number {
	return pendingArrivals.byReservation[reservationId] ?? 0;
}

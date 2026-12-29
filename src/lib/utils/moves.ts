/**
 * What a Move is told by, on the sheets and on the server.
 *
 * Pure, so that the button and the server cannot disagree.
 */

/**
 * Whether a meal is over: its last Seating has ended. A Guest of 19 h 00 who is late can still go
 * to 21 h 15. Instants, not hours: a dinner that ends after midnight is not over at midnight.
 */
export function mealIsOver(seatings: readonly { endTime: Date | string }[], now: Date): boolean {
	return seatings.every((seating) => new Date(seating.endTime) <= now);
}

/**
 * What is left of a time: « 11 places libres », « Complet », « Complet, 2 personnes de trop »;
 * null is a Seating without a limit.
 */
export function placesLeftFr(left: number | null): string {
	if (left === null) return 'Sans limite';
	if (left > 0) return `${left} ${left === 1 ? 'place libre' : 'places libres'}`;
	return left === 0 ? 'Complet' : `Complet, ${-left} ${left === -1 ? 'personne' : 'personnes'} de trop`;
}

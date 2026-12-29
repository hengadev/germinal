/**
 * What one save changed of the prices or of the places of an Event, for its line in the
 * Journal. A save may reach twelve Seatings at once: each change is said a single time,
 * with the Seatings it reached.
 */
export interface Reached<T> {
	/** Null for a value that is not one Seating's: the room, a meal without a Seating. */
	seatingId: string | null;
	before: T;
	after: T;
}

/** Null when nothing changed: then there is no line to write. */
export function changesOf<T>(reached: Reached<T>[]) {
	const changed = reached.filter((item) => JSON.stringify(item.before) !== JSON.stringify(item.after));
	if (changed.length === 0) return null;
	const pairs = new Map(changed.map(({ before, after }) => [JSON.stringify([before, after]), { before, after }]));
	return {
		changes: [...pairs.values()],
		seatingIds: [...new Set(changed.flatMap((item) => item.seatingId ?? []))],
	};
}

/**
 * The confirmed Reservations of an Event that are still to come — those a change to the Event
 * can surprise — as the editor shows them. A Seating is to come until it starts.
 */

/** A Seating as the Event page loads it: `reservationCount` counts the confirmed ones. */
export interface CountedSeating {
	id: string;
	startTime: string | Date;
	reservationCount: number;
}

const toCome = (sessions: readonly CountedSeating[], now: Date) =>
	sessions.filter((seating) => new Date(seating.startTime) > now);

const total = (sessions: readonly CountedSeating[]) =>
	sessions.reduce((sum, seating) => sum + seating.reservationCount, 0);

export function confirmedToCome(sessions: readonly CountedSeating[], now: Date = new Date()): number {
	return total(toCome(sessions, now));
}

/** The same by Day, a Day being the one its Service is on: a late Seating stays with its dinner. */
export function confirmedByDay(
	schedule: readonly { date: string; seatings: readonly { id: string }[] }[],
	sessions: readonly CountedSeating[],
	now: Date = new Date()
): Record<string, number> {
	const counts = new Map(toCome(sessions, now).map((seating) => [seating.id, seating.reservationCount]));
	const days: Record<string, number> = {};
	for (const service of schedule) {
		for (const { id } of service.seatings) {
			const count = counts.get(id) ?? 0;
			if (count > 0) days[service.date] = (days[service.date] ?? 0) + count;
		}
	}
	return days;
}

type Timed = { seatings: readonly { id?: string | null; start: string }[] };

/** The saved Seatings whose start is typed otherwise than saved. A new end or capacity moves nobody. */
export function movedSeatings(typed: readonly Timed[], saved: readonly Timed[]): string[] {
	const starts = new Map(saved.flatMap((service) => service.seatings.map((seating) => [seating.id, seating.start])));
	return typed.flatMap((service) =>
		service.seatings.flatMap(({ id, start }) => (id && start && starts.has(id) && starts.get(id) !== start ? [id] : []))
	);
}

/** How many Reservations those Seatings hold: a Reservation is for one Seating, so each counts once. */
export function confirmedAt(ids: readonly string[], sessions: readonly CountedSeating[], now: Date = new Date()): number {
	const moved = new Set(ids);
	return total(toCome(sessions, now).filter((seating) => moved.has(seating.id)));
}

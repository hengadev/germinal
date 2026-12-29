/**
 * Where an Event of the admin's list stands: to come, under way or over, and how full it is.
 * Everything is read on the Event's clock, so « Aujourd’hui » in Tokyo is not that of Paris.
 */
import { summarizeEvent, type BilanSeatingRow } from './bilan.ts';
import { dayOf } from './event-time.ts';

export type StandingSeating = BilanSeatingRow & { endTime: Date };

export interface Standing {
	over: boolean;
	/** « Aujourd’hui », « Dans 4 semaines », « Terminé »…; null without dates. */
	when: string | null;
	/** « 31 / 72 places » or « 31 personnes »; null when there is no Seating to count. */
	places: string | null;
}

interface DatedEvent {
	startDate?: Date | string | null;
	endDate?: Date | string | null;
	timeZone: string;
}

/**
 * Over once its last Seating has ended, which may be after midnight. A last Day still
 * without a Seating lasts until the end of that Day.
 */
function isOver(event: DatedEvent, seatings: readonly StandingSeating[], now: Date): boolean {
	if (!event.endDate) return false;
	const end = new Date(event.endDate);
	const lastDay = dayOf(end, event.timeZone);
	const ends = seatings.map((seating) => seating.endTime.getTime());
	if (!seatings.some((seating) => seating.date === lastDay)) ends.push(end.getTime());
	return now.getTime() >= Math.max(...ends);
}

const calendarDays = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

function whenWords(event: DatedEvent, over: boolean, now: Date): string | null {
	if (!event.startDate || !event.endDate) return null;
	if (over) return 'Terminé';
	const today = dayOf(now, event.timeZone);
	const first = dayOf(event.startDate, event.timeZone);
	const last = dayOf(event.endDate, event.timeZone);
	const days = calendarDays(today, first);
	if (days > 1) {
		if (days < 14) return `Dans ${days} jours`;
		if (days < 60) return `Dans ${Math.floor(days / 7)} semaines`;
		return `Dans ${Math.round(days / 30.44)} mois`;
	}
	if (days === 1) return 'Demain';
	// Past midnight, the evening before is still under way.
	return first === today && last === today ? 'Aujourd’hui' : 'En cours';
}

function placesWords(seatings: readonly StandingSeating[]): string | null {
	if (seatings.length === 0) return null;
	const { booked, walkInGuests, compGuests, capacity } = summarizeEvent([...seatings]);
	// Everyone who holds a place: a Walk-in or a Comp fills the room as much as a booking.
	const taken = booked + walkInGuests + compGuests;
	if (seatings.some((seating) => seating.totalCapacity === null)) {
		return `${taken} ${taken > 1 ? 'personnes' : 'personne'}`;
	}
	return `${taken} / ${capacity} ${capacity! > 1 ? 'places' : 'place'}`;
}

/** The places are those of the Seatings not yet ended, or of all of them once the Event is over. */
export function eventStanding(event: DatedEvent, seatings: readonly StandingSeating[], now: Date = new Date()): Standing {
	const over = isOver(event, seatings, now);
	return {
		over,
		when: whenWords(event, over, now),
		places: placesWords(over ? seatings : seatings.filter((seating) => seating.endTime > now)),
	};
}

interface GroupedEvent {
	id: string;
	visibility: string;
	startDate?: Date | string | null;
	endDate?: Date | string | null;
	updatedAt?: Date | string | null;
}

const time = (date: Date | string | null | undefined, missing: number) => (date ? new Date(date).getTime() : missing);

/** The groups of « Prochains d’abord », each in its own order. A group without an Event is left out. */
export function groupByStanding<T extends GroupedEvent>(events: readonly T[], standings: Record<string, Standing>) {
	const published = events.filter((event) => event.visibility !== 'draft');
	const groups = [
		{
			key: 'upcoming',
			title: 'En cours et à venir',
			events: published
				.filter((event) => !standings[event.id]?.over)
				// An Event announced without a date comes after the dated ones.
				.sort((a, b) => time(a.startDate, Number.MAX_SAFE_INTEGER) - time(b.startDate, Number.MAX_SAFE_INTEGER)),
		},
		{
			key: 'drafts',
			title: 'Brouillons',
			events: events
				.filter((event) => event.visibility === 'draft')
				.sort((a, b) => time(b.updatedAt, 0) - time(a.updatedAt, 0)),
		},
		{
			key: 'past',
			title: 'Passés',
			events: published
				.filter((event) => standings[event.id]?.over)
				.sort((a, b) => time(b.endDate, 0) - time(a.endDate, 0)),
		},
	];
	return groups.filter((group) => group.events.length > 0);
}

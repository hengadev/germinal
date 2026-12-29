/** The Waitlist as the Admin app says it, French only. */
import type { WaitlistRefusal } from './event-access.ts';
import { hourOf, PARIS, shortDay } from './french-dates.ts';
import { dayOf } from './event-time.ts';

export const placesFr = (n: number): string => `${n} place${n > 1 ? 's' : ''}`;

/** « 3 en attente », next to a Seating. */
export const waitingFr = (n: number): string => `${n} en attente`;

/** « 12 places, aucune libre ». */
export function seatsFr(total: number | null, free: number | null): string {
	if (free === null) return 'places sans limite';
	const left = free === 0 ? 'aucune libre' : `${free} libre${free > 1 ? 's' : ''}`;
	return total === null ? left : `${placesFr(total)}, ${left}`;
}

/** « 1 place libre », « Aucune place libre ». */
export const freeFr = (free: number): string => (free === 0 ? 'Aucune place libre' : `${placesFr(free)} libre${free > 1 ? 's' : ''}`);

/** Why nobody can be told of a Seating. */
export const REFUSAL_FR: Record<WaitlistRefusal, string> = {
	'event-not-published': 'L’événement n’est pas en ligne : personne ne peut être prévenu.',
	'seating-unpublished': 'Ce repas n’est pas en ligne : personne ne peut être prévenu.',
	'not-priced': 'Ce repas n’a pas encore de prix : personne ne peut être prévenu.',
	started: 'Ce repas est passé ou a commencé : personne ne peut être prévenu.',
	'not-open': 'Les réservations ne sont pas encore ouvertes : personne ne peut être prévenu.',
	closed: 'Les réservations sont fermées : personne ne peut être prévenu.',
	'waitlist-not-offered': 'La liste d’attente de ce repas est fermée : personne ne peut être prévenu.'
};

/** « Alice Fontaine, Marc Petit et Zoé Blanc ». */
export const namesFr = (names: string[]): string =>
	names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} et ${names.at(-1)}`;

/** « 29 déc. à 14 h 05 » in Paris, with the year when it is not this one. */
export function whenFr(instant: Date, now = new Date()): string {
	const day = dayOf(instant, PARIS);
	return `${shortDay(day, day.slice(0, 4) !== dayOf(now, PARIS).slice(0, 4))} à ${hourOf(instant, PARIS)}`;
}

export type LineState = 'waits' | 'sending' | 'told' | 'expired';

/** Someone in the line of a Seating, as the page shows them. */
export interface WaitingPerson {
	id: string;
	name: string;
	email: string;
	phone: string | null;
	quantity: number;
	/** Their place in the line; null for whoever no longer waits. */
	rank: number | null;
	state: LineState;
	/** « Prévenue le 29 déc. à 14 h 05 ». */
	says: string;
	/** « Demande du 27 déc. à 9 h 12, par SMS ». */
	asked: string;
	/** Whether their request fits in the places that are free now. */
	hasRoom: boolean;
}

/** A Seating that someone waits for, where the Event shows its Seatings. */
export interface WaitedSeating {
	id: string;
	day: string;
	meal: string;
	seats: string;
	waiting: number;
}

/** A Seating and its line. */
export interface WaitingLine {
	id: string;
	event: string;
	/** « ven. 22 janv. » */
	day: string;
	/** « Dîner de 19 h 00 » */
	meal: string;
	/** « 12 places, aucune libre » */
	seats: string;
	free: number | null;
	waiting: number;
	/** Why « Prévenir les prochains » is off; null when it is on. */
	off: string | null;
	/** Nobody of this line can be told, not even one by one. */
	closed: boolean;
	/** Whom « Prévenir les prochains » writes to, in their order. */
	next: { id: string; name: string; quantity: number }[];
	people: WaitingPerson[];
}

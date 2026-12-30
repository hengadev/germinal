import { asc } from 'drizzle-orm';
import { db } from '../db';
import { waitlist } from '../db/schema';
import { countWaiting, seatingsWaitedFor, type SeatingWaitedFor } from './waitlist';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { dayOf } from '#lib/utils/event-time.ts';
import { formatDay, hourOf, zoneNote } from '#lib/utils/french-dates.ts';
import { hasOwnTitle, adminSeatingTitle } from '#lib/utils/seating-title.ts';
import { freeFr, REFUSAL_FR, seatsFr, whenFr, type LineState, type WaitedSeating, type WaitingLine, type WaitingPerson } from '#lib/utils/waitlist-line.ts';
import { mealName, whoFits } from '#lib/utils/waitlist-words.ts';

type Entry = typeof waitlist.$inferSelect;

/** Beyond this, a day without its year could be taken for another. */
const YEAR_GOES_WITHOUT_SAYING = 300 * 24 * 60 * 60 * 1000;

const ASKED_BY = { email: ', par email', sms: ', par SMS', both: ', par email et SMS' };

function stateOf(entry: Entry, now: Date): LineState {
	if (entry.notified) return entry.notifiedAt ? 'told' : 'sending';
	return entry.expiresAt > now ? 'waits' : 'expired';
}

function saysOf(entry: Entry, state: LineState, now: Date): string {
	if (state === 'told') return `Prévenue le ${whenFr(entry.notifiedAt!, now)}`;
	if (state === 'sending') return 'Message envoyé, pas encore confirmé';
	return state === 'expired' ? `Demande expirée le ${whenFr(entry.expiresAt, now)}` : 'En attente';
}

function mealOf(seating: SeatingWaitedFor): string {
	const { startTime, event } = seating;
	const zone = zoneNote(startTime, event.timeZone);
	const more = [hasOwnTitle(seating) && adminSeatingTitle(seating, { timeZone: event.timeZone }), zone].filter(Boolean);
	return `${mealName(seating.kind, 'fr')} de ${hourOf(startTime, event.timeZone)}${more.length ? ` (${more.join(', ')})` : ''}`;
}

const isOver = (seating: SeatingWaitedFor, now: Date) => seating.startTime <= now;

/** The day of a Seating, its meal and its places, as every page says them. */
function namesOf(seating: SeatingWaitedFor, now: Date) {
	const near = !isOver(seating, now) && seating.startTime.getTime() - now.getTime() < YEAR_GOES_WITHOUT_SAYING;
	const day = dayOf(seating.startTime, seating.event.timeZone);
	return {
		// It never breaks at the end of a line.
		day: formatDay(day, { weekday: 'short', day: 'numeric', month: 'short', ...(near ? {} : { year: 'numeric' }) }).replaceAll(' ', '\u00a0'),
		meal: mealOf(seating),
		seats: seatsFr(seating.totalCapacity, seating.free)
	};
}

/** Of these Seatings, those that someone waits for, by date. */
export async function waitedAmong(seatingIds: string[]): Promise<WaitedSeating[]> {
	const now = new Date();
	const counts = await countWaiting(seatingIds);
	const seatings = await seatingsWaitedFor([...counts.keys()]);
	return seatings
		.sort((a, b) => a.startTime.getTime() - b.startTime.getTime())
		.map((seating) => ({ id: seating.id, ...namesOf(seating, now), waiting: counts.get(seating.id) ?? 0 }));
}

/**
 * The Waitlist, Seating by Seating: those to come first, the nearest one at the top, then those
 * that are over. In each, whoever waits in the order they asked, then the others. `asked`: a
 * Seating to give even when nobody waits for it.
 */
export async function waitingLines(asked?: string): Promise<WaitingLine[]> {
	const now = new Date();
	const entries: Entry[] = await db.select().from(waitlist).orderBy(asc(waitlist.createdAt), asc(waitlist.id));
	const bySeating = Map.groupBy(entries, (entry) => entry.eventSessionId);
	const seatings = await seatingsWaitedFor([...new Set([...bySeating.keys(), ...(asked ? [asked] : [])])]);

	seatings.sort((a, b) => {
		const over = isOver(a, now);
		if (over !== isOver(b, now)) return over ? 1 : -1;
		return (a.startTime.getTime() - b.startTime.getTime()) * (over ? -1 : 1);
	});

	return seatings.map((seating) => {
		const states = (bySeating.get(seating.id) ?? []).map((entry) => ({ entry, state: stateOf(entry, now) }));
		const waiting = states.filter(({ state }) => state === 'waits').map(({ entry }) => entry);
		const { free } = seating;
		const next = seating.refusal ? [] : whoFits(waiting, free);
		const off = seating.refusal
			? REFUSAL_FR[seating.refusal]
			: waiting.length === 0
				? 'Personne n’attend.'
				: free === 0
					? 'Aucune place libre.'
					: next.length === 0
						? `${freeFr(free!)} : trop peu pour chaque demande.`
						: null;

		const people = states.map(({ entry, state }): WaitingPerson => ({
			id: entry.id,
			name: entry.name,
			email: entry.email,
			phone: entry.phone,
			quantity: entry.quantity,
			rank: state === 'waits' ? waiting.indexOf(entry) + 1 : null,
			state,
			says: saysOf(entry, state, now),
			asked: `Demande du ${whenFr(entry.createdAt, now)}${ASKED_BY[entry.phone ? entry.notificationPreference : 'email']}`,
			hasRoom: free === null || entry.quantity <= free
		}));

		return {
			id: seating.id,
			event: adminEventTitle(seating.event),
			...namesOf(seating, now),
			free,
			waiting: waiting.length,
			off,
			closed: seating.refusal !== null,
			next: next.map(({ id, name, quantity }) => ({ id, name, quantity })),
			people: [...people.filter((one) => one.rank !== null), ...people.filter((one) => one.rank === null)]
		};
	});
}

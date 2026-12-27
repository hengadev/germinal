import { wholeHours } from '#lib/components/staff/arrivees/helpers.ts';
import { clockOf, dayOf, formatDayKey } from '#lib/utils/event-time.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar date `days` after `day`, both 'YYYY-MM-DD'. */
function shift(day: string, days: number): string {
	return new Date(Date.parse(`${day}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * A task's deadline as it is said, « Aujourd’hui à 16 h 33 » or « En retard · hier à
 * 18 h 00 ». The hour and the date are those of the Event's clock, wherever the phone is.
 */
export function deadlineLabel(due: Date, done: boolean, timeZone: string, now: Date): string {
	const day = dayOf(due, timeZone);
	const today = dayOf(now, timeZone);
	const date =
		day === today
			? 'aujourd’hui'
			: day === shift(today, -1)
				? 'hier'
				: day === shift(today, 1)
					? 'demain'
					: `le ${formatDayKey(day, 'fr', {
							day: 'numeric',
							month: 'long',
							...(day.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' as const })
						})}`;
	const when = `${date} à ${clockOf(due, timeZone).replace(':', ' h ')}`;
	const late = !done && due.getTime() < now.getTime();
	return wholeHours(late ? `En retard · ${when}` : when.charAt(0).toUpperCase() + when.slice(1));
}

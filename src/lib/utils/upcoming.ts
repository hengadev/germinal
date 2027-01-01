// The count line of « À venir » (issue 091): how many Events are coming and
// the months they start in, read on each Event's own clock.
import { formatSeatingDate, type EventTimeLocale } from '#lib/utils/event-time.ts';

export interface DatedEvent {
	startDate: Date | string | null;
	timeZone: string;
}

/**
 * « février – mai 2027 » from the first to the last Event's start (the list
 * is soonest first); the year is written once when both fall in it, and
 * « décembre 2026 – février 2027 » otherwise. One month gives « février 2027 ».
 * Empty when no Event has a start date.
 */
export function spanOf(events: DatedEvent[], lang: EventTimeLocale): string {
	const dated = events.filter((e): e is DatedEvent & { startDate: Date | string } => e.startDate !== null);
	if (dated.length === 0) return '';
	const part = (e: DatedEvent & { startDate: Date | string }, options: Intl.DateTimeFormatOptions) =>
		formatSeatingDate(e.startDate, e.timeZone, lang, options);
	const first = dated[0];
	const last = dated[dated.length - 1];
	const firstYear = part(first, { year: 'numeric' });
	const lastYear = part(last, { year: 'numeric' });
	const firstMonth = part(first, { month: 'long' });
	const lastMonth = part(last, { month: 'long' });
	if (firstMonth === lastMonth && firstYear === lastYear) return `${firstMonth} ${firstYear}`;
	if (firstYear === lastYear) return `${firstMonth} – ${lastMonth} ${lastYear}`;
	return `${firstMonth} ${firstYear} – ${lastMonth} ${lastYear}`;
}

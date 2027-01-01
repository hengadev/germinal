// The date block and the booking state of an Event to come, shared by « À venir »
// (a programme of rows) and a Talent's page (its rows under « Avec Germinal »).
import { formatSeatingDate, type EventTimeLocale } from '#lib/utils/event-time.ts';
import type { BookingSummary, Translate } from '#lib/utils/event-page.ts';

export interface DatedEvent {
	startDate: Date | string | null;
	endDate: Date | string | null;
	timeZone: string;
}

/** « 26–27 » and « févr. 2027 » (« 13 » and « févr. 2027 » for one day). */
export function dateBlockOf(e: DatedEvent, lang: EventTimeLocale): { days: string; month: string } {
	if (!e.startDate) return { days: '', month: '' };
	const start = new Date(e.startDate);
	const end = e.endDate ? new Date(e.endDate) : start;
	const day = (d: Date) => formatSeatingDate(d, e.timeZone, lang, { day: 'numeric' });
	const days = day(start) === day(end) ? day(start) : `${day(start)}–${day(end)}`;
	return { days, month: formatSeatingDate(start, e.timeZone, lang, { month: 'short', year: 'numeric' }) };
}

/** « 1er avril » in French, on the Event's clock. */
export function openingDayOf(e: DatedEvent, opensAt: Date | string, lang: EventTimeLocale): string {
	const date = formatSeatingDate(opensAt, e.timeZone, lang, { day: 'numeric', month: 'long' });
	return lang === 'fr' ? date.replace(/^1 /, '1er ') : date;
}

/** The booking state the Event's page shows, or empty when there is none to show. */
export function bookingStateOf(
	booking: { summary: BookingSummary; opensAt: Date | string | null },
	e: DatedEvent,
	lang: EventTimeLocale,
	t: Translate
): string {
	const { summary, opensAt } = booking;
	switch (summary) {
		case 'open':
			return t('aVenir.bookingOpen');
		case 'not-open':
			return opensAt
				? t('booking.bookingOpensOn', { values: { date: openingDayOf(e, opensAt, lang) } })
				: t('events.page.seating.opensSoon');
		case 'waitlist':
			return t('aVenir.fullWaitlist');
		case 'full':
			return t('events.page.seating.full');
		case 'closed':
			return t('booking.bookingClosed');
		default:
			return '';
	}
}

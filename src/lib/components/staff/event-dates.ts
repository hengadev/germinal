import { formatDayKey } from '#lib/utils/event-time.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** « Vendredi 25 décembre 2026 », « Du 22 au 24 janvier 2027 »: the Days of an Event, 'YYYY-MM-DD', in order. */
export function datesOf(dates: string[]): string {
	const [first, last] = [dates[0], dates[dates.length - 1]];
	if (dates.length === 1) return capital(formatDayKey(first, 'fr'));
	const year = (date: string) => date.slice(0, 4);
	const oneYear = year(first) === year(last);
	const full = (date: string) => formatDayKey(date, 'fr', { day: 'numeric', month: 'long', year: 'numeric' });
	const short = (date: string) => formatDayKey(date, 'fr', { day: 'numeric', month: 'long' });
	// « Du … au … » would promise the days between two that are apart.
	const apart = dates.some((date, i) => i > 0 && Date.parse(date) - Date.parse(dates[i - 1]) !== DAY_MS);
	if (apart) return new Intl.ListFormat('fr-FR').format(dates.map((date) => (oneYear && date !== last ? short(date) : full(date))));
	const sameMonth = first.slice(0, 7) === last.slice(0, 7);
	const from = sameMonth ? formatDayKey(first, 'fr', { day: 'numeric' }) : oneYear ? short(first) : full(first);
	return `Du ${from} au ${full(last)}`;
}

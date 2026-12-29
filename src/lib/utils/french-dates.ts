/**
 * The one place that writes a date or an hour in Admin and Staff: « 19 h 30 »,
 * « mercredi 30 décembre 2026 », « 30 déc. 2026 à 19 h 30 ».
 *
 * The zone is always said: the Event's for a Seating, Paris for everything
 * else, never that of the computer or of the server (production runs in UTC).
 * The public site, the emails and the texts to Guests keep `event-time.ts`.
 *
 * Every text comes out as a screen shows it, so that showing it needs nothing
 * more. `plain()` it for what is not read on a screen: the name of a button,
 * an option of a list, an address, a file, a comparison.
 */
import { clockOf, dayOf, DEFAULT_EVENT_TIME_ZONE } from './event-time.ts';

/** The clock of a booking made, a payment, an email, an arrival, the Journal. */
export const PARIS = DEFAULT_EVENT_TIME_ZONE;

type Instant = Date | string;

/**
 * A text as a screen shows it: a line never ends in the middle of « 19 h 00 »,
 * nor between « 1er » and its month. For a text written elsewhere (a typed
 * name, a sentence with its own hour): this module's already are.
 */
export const wholeHours = (text: string): string =>
	text.replace(/(\d) h (?=\d)/g, '$1\u00a0h\u00a0').replace(/\b1er /g, '1er\u00a0');

/** With ordinary spaces again, for what is not read on a screen (see above). */
export const plain = (text: string): string => text.replace(/\u00a0/g, ' ');

/** A text that starts a line. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `19:30` as « 19 h 30 ». */
export function clockText(clock: string): string {
	const [hour, minute] = clock.split(':');
	return wholeHours(`${Number(hour)} h ${minute}`);
}

/** « 19 h 30 » on the clock of `zone`. */
export const hourOf = (instant: Instant, zone: string): string => clockText(clockOf(instant, zone));

const FULL: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };

/** A calendar date (`YYYY-MM-DD`), which no zone moves, with the parts asked for. */
export function formatDay(day: string, options: Intl.DateTimeFormatOptions = FULL): string {
	// `Intl` writes « 1 janvier »; in figures, « 01/01 » stays as it is.
	const inFigures = options.month === 'numeric' || options.month === '2-digit';
	const parts = new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' }).formatToParts(
		new Date(`${day}T12:00:00Z`)
	);
	return wholeHours(
		parts.map((part) => (part.type === 'day' && part.value === '1' && !inFigures ? '1er' : part.value)).join('')
	);
}

/** « mercredi 30 décembre 2026 ». */
export const longDay = (day: string): string => formatDay(day);

/** « 30 déc. 2026 », or « 30 déc. » where the year goes without saying. */
export const shortDay = (day: string, withYear = true): string =>
	formatDay(day, { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }) });

/**
 * The days from one instant to another on the clock of `zone`: « 29–30 déc. 2026 »,
 * « 30 nov. – 2 déc. 2026 », « 31 déc. 2026 – 1er janv. 2027 », or the one date.
 * No space in it lets a line end; a line may still end after the dash, so show it `nowrap`.
 */
export function dayRange(start: Instant, end: Instant, zone: string): string {
	const first = dayOf(start, zone);
	const last = dayOf(end, zone);
	const until = shortDay(last);
	const range =
		first === last
			? until
			: first.slice(0, 7) === last.slice(0, 7)
				? `${formatDay(first, { day: 'numeric' })}–${until}`
				: `${shortDay(first, first.slice(0, 4) !== last.slice(0, 4))} – ${until}`;
	return range.replaceAll(' ', '\u00a0');
}

/** The Day of an instant in `zone`, « mercredi 30 décembre 2026 ». */
export const longDate = (instant: Instant, zone: string): string => longDay(dayOf(instant, zone));

/** The Day of an instant in `zone`, « 30 déc. 2026 ». */
export const shortDate = (instant: Instant, zone: string): string => shortDay(dayOf(instant, zone));

/** « 30 déc. 2026 à 19 h 30 », on the clock of `zone`. */
export const dateTime = (instant: Instant, zone: string): string =>
	`${shortDate(instant, zone)} à ${hourOf(instant, zone)}`;

/** `2026-12-30 19:30`, which every spreadsheet reads as a date. */
export const fileDateTime = (instant: Instant, zone: string): string =>
	`${dayOf(instant, zone)} ${clockOf(instant, zone)}`;

/** The French names that are not the one in the zone's own name. */
const CITIES: Record<string, string> = {
	Algiers: 'Alger',
	Athens: 'Athènes',
	Beirut: 'Beyrouth',
	Brussels: 'Bruxelles',
	Bucharest: 'Bucarest',
	Cairo: 'Le Caire',
	Copenhagen: 'Copenhague',
	Dubai: 'Dubaï',
	Havana: 'La Havane',
	Lisbon: 'Lisbonne',
	London: 'Londres',
	Mexico_City: 'Mexico',
	Montreal: 'Montréal',
	Moscow: 'Moscou',
	Noumea: 'Nouméa',
	Reunion: 'La Réunion',
	Seoul: 'Séoul',
	Singapore: 'Singapour',
	Vienna: 'Vienne',
	Warsaw: 'Varsovie',
};

/**
 * « heure de Londres », for a Seating whose clock is not that of Paris at that
 * moment; null when both say the same hour.
 */
export function zoneNote(instant: Instant, zone: string): string | null {
	if (fileDateTime(instant, zone) === fileDateTime(instant, PARIS)) return null;
	const last = zone.split('/').at(-1)!;
	const city = CITIES[last] ?? last.replaceAll('_', ' ');
	if (city.startsWith('Le ')) return `heure du ${city.slice(3)}`;
	return /^[AEÉÈIOU]/.test(city) ? `heure d’${city}` : `heure de ${city}`;
}

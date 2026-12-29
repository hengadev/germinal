// @vitest-environment node
/** To be run with TZ=UTC and TZ=Europe/Paris: the computer's zone changes nothing. */
import { describe, expect, it } from 'vitest';
import {
	clockText,
	dateTime,
	fileDateTime,
	formatDay,
	hourOf,
	longDate,
	longDay,
	dayRange,
	plain,
	shortDate,
	shortDay,
	wholeHours,
	zoneNote,
} from '../../../src/lib/utils/french-dates';
import { adminSeatingTitle } from '../../../src/lib/utils/seating-title';

const PARIS = 'Europe/Paris';
const LONDON = 'Europe/London';

describe('the forms of a date and of an hour', () => {
	const evening = '2026-12-30T18:30:00Z';

	it('writes « 19 h 30 », « mercredi 30 décembre 2026 », « 30 déc. 2026 » and both together', () => {
		expect(plain(hourOf(evening, PARIS))).toBe('19 h 30');
		expect(plain(longDate(evening, PARIS))).toBe('mercredi 30 décembre 2026');
		expect(plain(shortDate(evening, PARIS))).toBe('30 déc. 2026');
		expect(plain(dateTime(evening, PARIS))).toBe('30 déc. 2026 à 19 h 30');
		expect(plain(longDay('2026-12-30'))).toBe('mercredi 30 décembre 2026');
		expect(shortDay('2026-12-30', false)).toBe('30 déc.');
		expect(plain(clockText('09:05'))).toBe('9 h 05');
	});

	it('writes « 1er » for the first of a month, but not in figures', () => {
		expect(plain(longDay('2027-01-01'))).toBe('vendredi 1er janvier 2027');
		expect(plain(shortDay('2027-01-01'))).toBe('1er janv. 2027');
		expect(formatDay('2027-01-01', { day: 'numeric' })).toBe('1er');
		expect(formatDay('2027-01-01', { day: '2-digit', month: '2-digit', year: 'numeric' })).toBe('01/01/2027');
		expect(plain(longDay('2027-01-11'))).toBe('lundi 11 janvier 2027');
	});

	it('never lets a line end inside an hour, nor between « 1er » and its month', () => {
		expect(dateTime('2027-01-01T18:30:00Z', PARIS)).toBe('1er\u00a0janv. 2027 à 19\u00a0h\u00a030');
		expect(longDay('2027-03-01')).toBe('lundi 1er\u00a0mars 2027');
		// Shown as it comes, whole: nothing more to do on a screen.
		expect(clockText('19:30')).toBe('19\u00a0h\u00a030');
		expect(hourOf('2027-03-01T18:30:00Z', PARIS)).toBe('19\u00a0h\u00a030');
		expect(plain(hourOf('2027-03-01T18:30:00Z', PARIS))).toBe('19 h 30');
		expect(wholeHours('Le 1er mai à 9 h 05.')).toBe('Le 1er\u00a0mai à 9\u00a0h\u00a005.');
	});

	it('reads noon and midnight on the zone’s clock, with the Day that goes with it', () => {
		expect(plain(hourOf('2026-12-30T11:00:00Z', PARIS))).toBe('12 h 00');
		expect(plain(hourOf('2026-12-30T23:00:00Z', PARIS))).toBe('0 h 00');
		expect(plain(dateTime('2026-12-31T23:00:00Z', PARIS))).toBe('1er janv. 2027 à 0 h 00');
		expect(plain(dateTime('2026-12-31T23:00:00Z', LONDON))).toBe('31 déc. 2026 à 23 h 00');
	});

	it('follows the change of hour of March and of October', () => {
		expect(plain(hourOf('2027-03-28T00:59:00Z', PARIS))).toBe('1 h 59');
		expect(plain(hourOf('2027-03-28T01:00:00Z', PARIS))).toBe('3 h 00');
		expect(plain(hourOf('2027-10-31T00:30:00Z', PARIS))).toBe('2 h 30');
		expect(plain(hourOf('2027-10-31T01:30:00Z', PARIS))).toBe('2 h 30');
		expect(plain(dateTime('2027-10-31T23:00:00Z', PARIS))).toBe('1er nov. 2027 à 0 h 00');
	});

	it('reads London in summer an hour behind Paris', () => {
		expect(plain(hourOf('2027-07-15T18:00:00Z', LONDON))).toBe('19 h 00');
		expect(plain(hourOf('2027-07-15T18:00:00Z', PARIS))).toBe('20 h 00');
		expect(fileDateTime('2027-07-15T23:30:00Z', LONDON)).toBe('2027-07-16 00:30');
		expect(fileDateTime('2027-07-15T23:30:00Z', 'America/New_York')).toBe('2027-07-15 19:30');
	});
});

describe('zoneNote', () => {
	const at = '2027-02-11T19:00:00Z';

	it('names the city of a clock that is not that of Paris', () => {
		expect(zoneNote(at, LONDON)).toBe('heure de Londres');
		expect(zoneNote(at, 'Europe/Athens')).toBe('heure d’Athènes');
		expect(zoneNote(at, 'Africa/Cairo')).toBe('heure du Caire');
		expect(zoneNote(at, 'America/New_York')).toBe('heure de New York');
	});

	it('says nothing where the hour is that of Paris', () => {
		expect(zoneNote(at, PARIS)).toBeNull();
		expect(zoneNote(at, 'Europe/Brussels')).toBeNull();
	});
});

describe('adminSeatingTitle', () => {
	const startTime = '2026-12-30T18:30:00Z';
	const paris = { timeZone: PARIS };

	it('takes the French title, the English one only without a French one', () => {
		expect(adminSeatingTitle({ titleFr: 'Dernier service', titleEn: 'Last seating', startTime }, paris)).toBe('Dernier service');
		expect(adminSeatingTitle({ titleFr: ' ', titleEn: 'Last seating', startTime }, paris)).toBe('Last seating');
	});

	it('names a Seating without a title by its meal, Day and hour, in French', () => {
		const untitled = { titleFr: null, titleEn: null };
		expect(adminSeatingTitle({ ...untitled, startTime }, paris)).toBe('Dîner, mercredi 30 décembre 2026, 19 h 30');
		expect(adminSeatingTitle({ ...untitled, startTime: '2027-01-01T12:00:00Z' }, { timeZone: LONDON })).toBe(
			'Déjeuner, vendredi 1er janvier 2027, 12 h 00'
		);
	});
});

describe('the days of an Event, on one line', () => {
	const range = (start: string, end: string, zone = 'Europe/Paris') => plain(dayRange(start, end, zone));

	it.each([
		['2026-12-29T18:00:00Z', '2026-12-30T22:00:00Z', '29–30 déc. 2026'],
		['2026-12-29T11:00:00Z', '2026-12-29T22:00:00Z', '29 déc. 2026'],
		['2026-11-30T18:00:00Z', '2026-12-02T18:00:00Z', '30 nov. – 2 déc. 2026'],
		['2026-12-31T18:00:00Z', '2027-01-01T18:00:00Z', '31 déc. 2026 – 1er janv. 2027'],
		['2027-01-01T11:00:00Z', '2027-01-02T11:00:00Z', '1er–2 janv. 2027'],
	])('%s to %s: %s', (start, end, text) => expect(range(start, end)).toBe(text));

	it('is counted on the clock of the Event, and no space in it breaks a line', () => {
		expect(range('2026-12-29T23:30:00Z', '2026-12-30T22:00:00Z', 'Europe/London')).toBe('29–30 déc. 2026');
		expect(range('2026-12-29T23:30:00Z', '2026-12-30T22:00:00Z')).toBe('30 déc. 2026');
		expect(dayRange('2026-12-31T18:00:00Z', '2027-01-01T18:00:00Z', 'Europe/Paris')).not.toContain(' ');
	});
});

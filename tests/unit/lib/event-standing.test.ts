import { describe, expect, it } from 'vitest';
import { eventStanding, groupByStanding, type Standing, type StandingSeating } from '../../../src/lib/utils/event-standing.ts';
import { addDays, dayEnd, dayStart, wallClockToInstant } from '../../../src/lib/utils/event-time.ts';
import { cannotDeleteEvent } from '../../../src/lib/utils/event-deletion.ts';

const PARIS = 'Europe/Paris';
const TOKYO = 'Asia/Tokyo';

/** An Event from its first to its last Day, as the schedule saves it. */
const event = (first: string, last = first, timeZone = PARIS) => ({
	startDate: dayStart(first, timeZone),
	endDate: dayEnd(last, timeZone),
	timeZone,
});

/** A Seating of `day`, from `start` to `end` in minutes; beyond 24 h it ends the next morning. */
const seating = (day: string, start = 19 * 60, end = 23 * 60, figures: Partial<StandingSeating> = {}, zone = PARIS): StandingSeating => ({
	eventId: 'e',
	date: day,
	kind: 'dinner',
	endTime: wallClockToInstant(day, end, zone),
	booked: 0,
	arrived: 0,
	noShows: 0,
	walkInGuests: 0,
	compGuests: 0,
	totalCapacity: 40,
	...figures,
});

const at = (day: string, hour: number, minute = 0, zone = PARIS) => wallClockToInstant(day, hour * 60 + minute, zone);
const NOW = at('2026-12-29', 12);

describe('the words for the date', () => {
	it.each([
		['2026-12-29', 'Aujourd’hui'],
		['2026-12-30', 'Demain'],
		['2027-01-03', 'Dans 5 jours'],
		['2027-01-11', 'Dans 13 jours'],
		['2027-01-12', 'Dans 2 semaines'],
		['2027-01-26', 'Dans 4 semaines'],
		['2027-03-30', 'Dans 3 mois'],
		['2026-12-28', 'Terminé'],
	])('an Event of %s is « %s »', (day, words) => {
		expect(eventStanding(event(day), [seating(day)], NOW).when).toBe(words);
	});

	it('is « En cours » at half past midnight, and over once the last Seating has ended', () => {
		const tonight = event('2026-12-29');
		const late = [seating('2026-12-29', 20 * 60, 25 * 60)];
		expect(eventStanding(tonight, late, at('2026-12-29', 23)).when).toBe('Aujourd’hui');
		expect(eventStanding(tonight, late, at('2026-12-30', 0, 30))).toMatchObject({ when: 'En cours', over: false });
		expect(eventStanding(tonight, late, at('2026-12-30', 1))).toMatchObject({ when: 'Terminé', over: true });
	});

	it('is « En cours » from the first to the last Day of an Event of three days', () => {
		const three = event('2026-12-28', '2026-12-30');
		const seatings = ['2026-12-28', '2026-12-29', '2026-12-30'].map((day) => seating(day));
		for (const now of [at('2026-12-28', 9), NOW, at('2026-12-30', 22)]) {
			expect(eventStanding(three, seatings, now).when).toBe('En cours');
		}
		expect(eventStanding(three, seatings, at('2026-12-30', 23)).when).toBe('Terminé');
	});

	it('waits for the end of a last Day that has no Seating yet', () => {
		const two = event('2026-12-28', '2026-12-29');
		expect(eventStanding(two, [seating('2026-12-28')], NOW).over).toBe(false);
		expect(eventStanding(two, [seating('2026-12-28')], at('2026-12-30', 1)).over).toBe(true);
	});

	it('is read on the Event’s clock', () => {
		// 17 h in Paris is 1 h the next day in Tokyo.
		const now = at('2026-12-29', 17);
		const day = '2026-12-30';
		expect(eventStanding(event(day, day, TOKYO), [seating(day, 19 * 60, 23 * 60, {}, TOKYO)], now).when).toBe('Aujourd’hui');
		expect(eventStanding(event(day), [seating(day)], now).when).toBe('Demain');
	});

	it('says nothing of an Event without a date, and a date without Seatings has no places', () => {
		const none = { startDate: null, endDate: null, timeZone: PARIS };
		expect(eventStanding(none, [], NOW)).toEqual({ over: false, when: null, places: null });
		expect(eventStanding(event(addDays('2026-12-29', 1)), [], NOW)).toEqual({ over: false, when: 'Demain', places: null });
	});
});

describe('the places', () => {
	const two = event('2026-12-28', '2026-12-30');
	const past = seating('2026-12-28', undefined, undefined, { booked: 30 });
	const toCome = seating('2026-12-30', undefined, undefined, { booked: 25, walkInGuests: 2, compGuests: 4, totalCapacity: 72 });

	it('counts everyone who holds a place at the Seatings to come', () => {
		expect(eventStanding(two, [past, toCome], NOW).places).toBe('31 / 72 places');
	});

	it('counts every Seating once the Event is over', () => {
		expect(eventStanding(two, [past, toCome], at('2027-01-05', 12)).places).toBe('61 / 112 places');
	});

	it('counts persons when a Seating has no limit', () => {
		expect(eventStanding(two, [toCome, { ...toCome, booked: 0, walkInGuests: 0, compGuests: 0, totalCapacity: null }], NOW).places).toBe('31 personnes');
		expect(eventStanding(two, [seating('2026-12-30', 0, 60, { booked: 1, totalCapacity: null })], NOW).places).toBe('1 personne');
	});
});

describe('the groups', () => {
	const row = (id: string, visibility: string, day: string | null, updated = '2026-12-01') => ({
		id,
		visibility,
		startDate: day ? dayStart(day, PARIS) : null,
		endDate: day ? dayEnd(day, PARIS) : null,
		updatedAt: updated,
	});
	const standings = (...over: string[]) =>
		Object.fromEntries(over.map((id) => [id, { over: true, when: 'Terminé', places: null } satisfies Standing]));
	const read = (groups: ReturnType<typeof groupByStanding>) => groups.map((g) => [g.title, g.events.map((e) => e.id)]);

	it('puts the next first, then the Drafts last changed first, then the past latest first', () => {
		const events = [
			row('announced', 'public', null),
			row('later', 'public', '2027-02-01'),
			row('old', 'private', '2026-10-01'),
			row('idea', 'draft', null, '2026-12-01'),
			row('next', 'private', '2026-12-30'),
			row('recent', 'public', '2026-12-01'),
			row('worked', 'draft', '2026-01-01', '2026-12-20'),
		];
		expect(read(groupByStanding(events, standings('old', 'recent', 'worked')))).toEqual([
			['En cours et à venir', ['next', 'later', 'announced']],
			['Brouillons', ['worked', 'idea']],
			['Passés', ['recent', 'old']],
		]);
	});

	it('leaves out a group without an Event', () => {
		expect(read(groupByStanding([row('idea', 'draft', null)], {}))).toEqual([['Brouillons', ['idea']]]);
		expect(groupByStanding([], {})).toEqual([]);
	});
});

describe('why an Event with Reservations stays', () => {
	it('counts them', () => {
		expect(cannotDeleteEvent(20)).toBe(
			'Cet événement a 20 réservations et ne peut pas être supprimé. Passez-le en brouillon pour le retirer du site.'
		);
		expect(cannotDeleteEvent(1)).toContain('a 1 réservation et');
	});
});

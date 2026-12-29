import { describe, expect, it } from 'vitest';
import { confirmedAt, confirmedByDay, confirmedToCome, movedSeatings } from '../../../src/lib/utils/reservations-to-come';
import { movedNotice, offlineConsequence } from '../../../src/lib/utils/editor-held';

const NOW = new Date('2099-01-10T12:00:00Z');
const seating = (id: string, startTime: string, reservationCount: number) => ({ id, startTime, reservationCount });
const sessions = [
	seating('past', '2099-01-09T19:00:00Z', 9),
	seating('lunch', '2099-01-11T12:00:00Z', 2),
	seating('dinner', '2099-01-11T19:00:00Z', 4),
	// After midnight, still the dinner of the 12th.
	seating('late', '2099-01-13T00:30:00Z', 1),
];
const schedule = [
	{ date: '2099-01-09', seatings: [{ id: 'past', start: '19:00' }] },
	{ date: '2099-01-11', seatings: [{ id: 'lunch', start: '12:00' }, { id: 'dinner', start: '19:00' }] },
	{ date: '2099-01-12', seatings: [{ id: 'late', start: '00:30' }] },
];
const typed = (starts: Record<string, string>) =>
	schedule.map((service) => ({ seatings: service.seatings.map(({ id, start }) => ({ id, start: starts[id] ?? start })) }));

describe('the confirmed Reservations to come', () => {
	it('counts those of the Seatings that have not started', () => {
		expect(confirmedToCome(sessions, NOW)).toBe(7);
	});

	it('counts them on the Day of their Service, and leaves the past Days out', () => {
		expect(confirmedByDay(schedule, sessions, NOW)).toEqual({ '2099-01-11': 6, '2099-01-12': 1 });
	});

	it('finds the Seatings whose hour is typed anew, not the new ones', () => {
		expect(movedSeatings(typed({}), schedule)).toEqual([]);
		expect(movedSeatings([...typed({ lunch: '12:30', dinner: '20:00' }), { seatings: [{ id: null, start: '21:00' }] }], schedule)).toEqual([
			'lunch',
			'dinner',
		]);
	});

	it('counts each Reservation of the moved Seatings once', () => {
		expect(confirmedAt(['lunch', 'dinner', 'dinner', 'past'], sessions, NOW)).toBe(6);
		expect(confirmedAt([], sessions, NOW)).toBe(0);
	});
});

describe('what is said of them', () => {
	it('says nothing of an hour that moves nobody, and agrees with one', () => {
		expect(movedNotice(0)).toBe('');
		expect(movedNotice(1)).toBe('1 réservation confirmée change d’heure. Aucun message ne lui est envoyé.');
		expect(movedNotice(6)).toBe('6 réservations confirmées changent d’heure. Aucun message ne leur est envoyé.');
	});

	it('says what taking the Event off the site does', () => {
		expect(offlineConsequence(6)).toBe(
			'Sa page ne sera plus accessible. 6 réservations confirmées restent valables et personne n’est prévenu.'
		);
		expect(offlineConsequence(1)).toContain('1 réservation confirmée reste valable et personne');
	});
});

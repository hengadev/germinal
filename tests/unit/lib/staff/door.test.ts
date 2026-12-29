/** What the door is told of a Ticket: the meal expected, and a Ticket already used. */
import { wholeHours } from '../../../../src/lib/utils/french-dates';
import { describe, expect, it } from 'vitest';
import {
	isMealExpected,
	scanMeal,
	usedTicketMessage,
} from '../../../../src/lib/components/staff/arrivees/helpers';

const at = (hour: string) => new Date(`2099-01-22T${hour}:00Z`);
const seating = (id: string, serviceKind: 'lunch' | 'dinner', start: string, end: string) =>
	({ id, serviceKind, startTime: at(start).toISOString(), endTime: at(end).toISOString() }) as never;

const day = [
	seating('lunch', 'lunch', '12:00', '14:00'),
	seating('dinner', 'dinner', '19:00', '21:00'),
	seating('late', 'dinner', '21:00', '23:00'),
];
const expectedAt = (id: string, hour: string) => isMealExpected(scanMeal(day, id, 'UTC')!, at(hour));

describe('the meal of a scanned party', () => {
	it('says the Service and the hour of its Seating', () => {
		expect(scanMeal(day, 'dinner', 'Europe/Paris')).toMatchObject({ service: 'dinner', time: '20\u00a0h\u00a000' });
		expect(scanMeal(day, 'gone', 'UTC')).toBeNull();
	});

	it.each([
		['lunch', '11:30', true],
		['lunch', '13:00', true],
		['dinner', '12:27', false],
		['dinner', '14:00', true],
		['dinner', '19:30', true],
		['dinner', '21:00', false],
		['late', '20:30', false],
		['late', '21:00', true],
		['late', '23:30', false],
	])('the %s guests at %s: expected %s', (id, hour, expected) => {
		expect(expectedAt(id, hour)).toBe(expected);
	});
});

describe('a Ticket already used', () => {
	it('says who came in, and when', () => {
		expect(usedTicketMessage('Paul Martin', 3, '12 h 21')).toBe('Paul Martin, 3 personnes : déjà entrées à 12 h 21.');
		expect(usedTicketMessage('Paul Martin', 1, '12 h 21')).toBe('Paul Martin, 1 personne : déjà entrée à 12 h 21.');
	});

	it('gives no name without the guest list', () => {
		expect(usedTicketMessage(null, 3, '12 h 21')).toBe('Billet déjà utilisé à 12 h 21.');
	});

	it('does without the hour a copy of the Day taken before did not keep', () => {
		expect(usedTicketMessage('Paul Martin', 3, undefined)).toBe('Tout le groupe est déjà entré.');
	});
});

it('an hour is never cut at the end of a line', () => {
	expect(wholeHours('Copie de 9 h 05, dîner de 19 h 00.')).toBe('Copie de 9\u00a0h\u00a005, dîner de 19\u00a0h\u00a000.');
	expect(wholeHours('Billet introuvable. Attendez 2 h.')).toBe('Billet introuvable. Attendez 2 h.');
});

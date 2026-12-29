import { describe, expect, it } from 'vitest';
import { mealIsOver, placesLeftFr } from '../../../src/lib/utils/moves';

describe('mealIsOver', () => {
	// A dinner in Paris on 22 January, the last Seating of which ends at 0 h 30.
	const dinner = [{ endTime: '2027-01-22T20:00:00Z' }, { endTime: new Date('2027-01-22T23:30:00Z') }];

	it.each([
		['the day before', '2027-01-21T12:00:00Z', false],
		['once the first Seating has ended', '2027-01-22T20:30:00Z', false],
		['after midnight, while the last one goes on', '2027-01-22T23:15:00Z', false],
		['when the last one ends', '2027-01-22T23:30:00Z', true],
	])('%s', (_when, now, over) => {
		expect(mealIsOver(dinner, new Date(now))).toBe(over);
	});
});

describe('placesLeftFr', () => {
	it.each([
		[null, 'Sans limite'],
		[11, '11 places libres'],
		[1, '1 place libre'],
		[0, 'Complet'],
		[-1, 'Complet, 1 personne de trop'],
		[-2, 'Complet, 2 personnes de trop'],
	])('%s', (left, text) => {
		expect(placesLeftFr(left)).toBe(text);
	});
});

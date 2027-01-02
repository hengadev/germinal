import { describe, it, expect } from 'vitest';
import { spanOf } from '#lib/utils/upcoming.ts';

const PARIS = 'Europe/Paris';

describe('spanOf', () => {
	it('is empty without a dated Event', () => {
		expect(spanOf([], 'fr')).toBe('');
		expect(spanOf([{ startDate: null, timeZone: PARIS }], 'fr')).toBe('');
	});

	it('names one month and its year for one Event', () => {
		expect(spanOf([{ startDate: '2027-02-13T19:00:00+01:00', timeZone: PARIS }], 'fr')).toBe('février 2027');
	});

	it('gives the months of the first and last Event once with the year, in one year', () => {
		const events = [
			{ startDate: '2027-02-13T19:00:00+01:00', timeZone: PARIS },
			{ startDate: '2027-03-20T19:00:00+01:00', timeZone: PARIS },
			{ startDate: '2027-05-08T19:00:00+02:00', timeZone: PARIS },
		];
		expect(spanOf(events, 'fr')).toBe('février – mai 2027');
	});

	it('gives the year on both sides across two years', () => {
		const events = [
			{ startDate: '2026-12-10T19:00:00+01:00', timeZone: PARIS },
			{ startDate: '2027-02-04T19:00:00+01:00', timeZone: PARIS },
		];
		expect(spanOf(events, 'fr')).toBe('décembre 2026 – février 2027');
	});

	it('reads the dates on each Event clock', () => {
		// 2027-03-01 00:30 in Paris is still 2027-02-28 in New York.
		const events = [{ startDate: '2027-03-01T00:30:00+01:00', timeZone: 'America/New_York' }];
		expect(spanOf(events, 'en')).toBe('February 2027');
	});
});

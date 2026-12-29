// @vitest-environment node
/** The days and weeks of a period: the Paris calendar, whatever the clock of the server. */
import { describe, expect, it } from 'vitest';
import { percentShares } from '../../../src/lib/utils/analytics';
import { dayOf, DEFAULT_EVENT_TIME_ZONE } from '../../../src/lib/utils/event-time';
import { lastDays, salesByDay, salesByWeek, scaleTop } from '../../../src/lib/utils/sales-days';

const starts = (bars: { start: string }[]) => bars.map((bar) => bar.start);

describe('the days of a period', () => {
	it('counts each day once across the two changes of hour, of 23 and 25 hours', () => {
		expect(starts(salesByDay([], '2026-03-28', '2026-03-30'))).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
		expect(starts(salesByDay([], '2026-10-24', '2026-10-26'))).toEqual(['2026-10-24', '2026-10-25', '2026-10-26']);
	});

	it('starts the last 7 days at midnight in Paris, on both sides of a change of hour', () => {
		// 00:30 in Paris on 30 March, still the 29th in UTC.
		const spring = lastDays(7, new Date('2026-03-29T22:30:00Z'));
		expect(spring).toMatchObject({ from: '2026-03-24', to: '2026-03-30' });
		expect(spring.since.toISOString()).toBe('2026-03-23T23:00:00.000Z');
		const autumn = lastDays(7, new Date('2026-10-26T11:00:00Z'));
		expect(autumn).toMatchObject({ from: '2026-10-20', to: '2026-10-26' });
		expect(autumn.since.toISOString()).toBe('2026-10-19T22:00:00.000Z');
	});

	it('keeps a sale of 23:30 in Paris on its day, in winter as in summer', () => {
		for (const instant of ['2026-12-21T22:30:00Z', '2026-07-21T21:30:00Z']) {
			const date = dayOf(new Date(instant), DEFAULT_EVENT_TIME_ZONE);
			expect(date.endsWith('-21')).toBe(true);
			const bars = salesByDay([{ date, revenue: 500 }], date, date.replace('-21', '-22'));
			expect(bars.map((bar) => bar.amount)).toEqual([500, 0]);
		}
	});

	it('has every day at 0 for a period without a sale', () => {
		expect(salesByDay([], '2026-12-23', '2026-12-29').map((bar) => bar.amount)).toEqual([0, 0, 0, 0, 0, 0, 0]);
		expect(salesByWeek([])).toEqual([]);
	});

	it('makes one day, and one week, of a period of one day', () => {
		const day = salesByDay([{ date: '2026-12-29', revenue: 1200 }], '2026-12-29', '2026-12-29');
		expect(day).toEqual([{ start: '2026-12-29', amount: 1200 }]);
		// A Tuesday: its week is the one of Monday 28.
		expect(salesByWeek(day)).toEqual([{ start: '2026-12-28', amount: 1200 }]);
	});

	it('sums the weeks from Monday to Sunday, across the year', () => {
		const sales = [
			{ date: '2026-12-27', revenue: 100 },
			{ date: '2026-12-28', revenue: 200 },
			{ date: '2027-01-03', revenue: 300 },
			{ date: '2027-01-04', revenue: 400 },
		];
		expect(salesByWeek(salesByDay(sales, '2026-12-27', '2027-01-04'))).toEqual([
			{ start: '2026-12-21', amount: 100 },
			{ start: '2026-12-28', amount: 500 },
			{ start: '2027-01-04', amount: 400 },
		]);
	});

	it('puts a round amount at the top of the scale, with a round half', () => {
		expect([0, 9000, 20550, 87500, 100000, 415500].map(scaleTop)).toEqual([100, 10000, 30000, 100000, 100000, 500000]);
	});
});

describe('« Part »', () => {
	it('adds up to 100 by giving the points left to those that lost the most', () => {
		expect(percentShares([1, 1, 1])).toEqual([34, 33, 33]);
		expect(percentShares([375, 10])).toEqual([97, 3]);
		expect(percentShares([1000, 1, 1])).toEqual([100, 0, 0]);
		expect(percentShares([])).toEqual([]);
	});
});

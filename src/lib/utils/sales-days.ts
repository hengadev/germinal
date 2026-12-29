/**
 * The days and weeks of the figures of a period, on the Paris calendar: a sale
 * at 23:30 in Paris is of that day, whatever the date is in UTC.
 */
import { addDays, DEFAULT_EVENT_TIME_ZONE, dayOf, dayStart, formatDayKey } from './event-time.ts';

/** The last `days` Days, today included: its first Day, and the instant it starts. */
export function lastDays(days: number, now: Date): { from: string; to: string; since: Date } {
	const to = dayOf(now, DEFAULT_EVENT_TIME_ZONE);
	const from = addDays(to, 1 - days);
	return { from, to, since: dayStart(from, DEFAULT_EVENT_TIME_ZONE) };
}

/** A day, or a week, and what was sold in it. */
export interface SalesBar {
	/** 'YYYY-MM-DD'; for a week, its Monday. */
	start: string;
	amount: number;
}

/** One bar per day from `from` to `to`, days without a sale at 0. */
export function salesByDay(sales: { date: string; revenue: number }[], from: string, to: string): SalesBar[] {
	const amounts = new Map<string, number>();
	for (const sale of sales) amounts.set(sale.date, (amounts.get(sale.date) ?? 0) + sale.revenue);
	const bars: SalesBar[] = [];
	for (let day = from; day <= to; day = addDays(day, 1)) bars.push({ start: day, amount: amounts.get(day) ?? 0 });
	return bars;
}

function mondayOf(day: string): string {
	const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
	return addDays(day, -((weekday + 6) % 7));
}

/** The same days, summed by week, from Monday to Sunday. */
export function salesByWeek(days: SalesBar[]): SalesBar[] {
	const weeks: SalesBar[] = [];
	for (const day of days) {
		const start = mondayOf(day.start);
		const last = weeks.at(-1);
		if (last?.start === start) last.amount += day.amount;
		else weeks.push({ start, amount: day.amount });
	}
	return weeks;
}

/** Beyond so many days the bars are weeks; a phone has less room for them. */
export const WEEKS_BEYOND_DAYS = 60;
export const PHONE_WEEKS_BEYOND_DAYS = 15;

/** « 21 déc. », with the year where several are on the same axis. */
export function shortDay(day: string, withYear: boolean): string {
	return formatDayKey(day, 'fr', { day: 'numeric', month: 'short', ...(withYear && { year: 'numeric' }) });
}

/**
 * The top of the scale of a chart, in cents: a round amount at or above the
 * highest bar, whose half is round too.
 */
export function scaleTop(highest: number): number {
	const euros = Math.max(highest / 100, 1);
	const power = 10 ** Math.floor(Math.log10(euros));
	const step = [1, 2, 3, 4, 5, 6, 8, 10].find((s) => s * power >= euros) ?? 10;
	return step * power * 100;
}

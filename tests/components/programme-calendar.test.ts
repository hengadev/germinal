/** The calendar of « Dates & séances », with the keyboard. */
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProgrammeCalendar from '../../src/lib/components/admin/schedule/ProgrammeCalendar.svelte';
import { EMPTY_MEAL, Programme, type ScheduleSource } from '../../src/lib/components/admin/schedule/programme.svelte.ts';

afterEach(cleanup);

function open(days: string[], props: { selected?: string[]; editable?: boolean } = {}) {
	const source: ScheduleSource = { days, meal: () => ({ ...EMPTY_MEAL, served: true, starts: ['19:00'], duration: 120 }), write: vi.fn() };
	render(ProgrammeCalendar, { programme: new Programme(source, 'seances'), ...props });
}
const cell = (date: string) => document.querySelector<HTMLElement>(`[data-date="${date}"]`)!;
const stops = () => [...document.querySelectorAll<HTMLElement>('[data-date]')].filter((el) => el.tabIndex === 0).map((el) => el.dataset.date);
const chosen = () => [...document.querySelectorAll<HTMLElement>('[data-date][aria-pressed="true"]')].map((el) => el.dataset.date);
const press = (key: string, shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key, shiftKey });

describe('the calendar of « Dates & séances »', () => {
	it('is one stop of Tab: the day chosen, else the first of the month', () => {
		open(['2099-12-10', '2099-12-11'], { selected: ['2099-12-11'] });
		expect(stops()).toEqual(['2099-12-11']);
		cleanup();
		open(['2099-12-10']);
		expect(stops()).toEqual(['2099-12-01']);
	});

	it('where days are only chosen, stops on one that can be', () => {
		open(['2099-12-10'], { editable: false });
		expect(stops()).toEqual(['2099-12-10']);
	});

	it('goes from day to day, to both ends of the month and beyond', async () => {
		open(['2099-12-10']);
		cell('2099-12-10').focus();
		await press('ArrowDown');
		await vi.waitFor(() => expect(cell('2099-12-17')).toHaveFocus());
		await press('End');
		await vi.waitFor(() => expect(cell('2099-12-31')).toHaveFocus());
		await press('ArrowRight');
		await vi.waitFor(() => expect(cell('2100-01-01')).toHaveFocus());
		expect(stops()).toEqual(['2100-01-01']);
		await press('ArrowLeft');
		await press('Home');
		await vi.waitFor(() => expect(cell('2099-12-01')).toHaveFocus());
	});

	it('chooses the days passed with Shift, and none without', async () => {
		open(['2099-12-10', '2099-12-11', '2099-12-13']);
		cell('2099-12-10').focus();
		await press('ArrowRight');
		await vi.waitFor(() => expect(cell('2099-12-11')).toHaveFocus());
		expect(chosen()).toEqual([]);
		await press('ArrowRight', true);
		await vi.waitFor(() => expect(cell('2099-12-12')).toHaveFocus());
		await press('ArrowRight', true);
		await vi.waitFor(() => expect(chosen()).toEqual(['2099-12-11', '2099-12-13']));
	});
});

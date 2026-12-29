/** The chart of what was paid online, read with the arrows, and Bilan's « Pointage non utilisé ». */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import SalesChart from '../../src/lib/components/admin/SalesChart.svelte';
import Bilan from '../../src/routes/(admin)/admin/bilan/+page.svelte';
import { summarizeEvent, type BilanSeatingRow } from '../../src/lib/utils/bilan';

const spaced = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

const bars = [
	{ start: '2026-12-27', amount: 4000 },
	{ start: '2026-12-28', amount: 0 },
	{ start: '2026-12-29', amount: 13000 },
];

describe('the chart', () => {
	const reading = () => spaced(screen.getByTestId('reading').textContent);

	it('reads each day with the arrows, a day without a sale included', async () => {
		render(SalesChart, { bars, currency: 'EUR', by: 'day' });
		const chart = screen.getByRole('slider', { name: 'Payé en ligne par jour' });
		expect(reading()).toBe('Choisissez une barre pour lire son montant.');

		await fireEvent.focus(chart);
		expect(reading()).toBe('29 déc. : 130,00 €');
		await fireEvent.keyDown(chart, { key: 'ArrowLeft' });
		expect(reading()).toBe('28 déc. : 0,00 €');
		await fireEvent.keyDown(chart, { key: 'Home' });
		await fireEvent.keyDown(chart, { key: 'ArrowLeft' });
		expect(reading()).toBe('27 déc. : 40,00 €');
		expect(spaced(chart.getAttribute('aria-valuetext'))).toBe('27 déc. : 40,00 €');
		await fireEvent.keyDown(chart, { key: 'End' });
		expect(reading()).toBe('29 déc. : 130,00 €');
	});

	it('says the total, and gives a screen reader the same days as a table', () => {
		render(SalesChart, { bars, currency: 'EUR', by: 'day' });
		expect(screen.getAllByText('170,00 €', { normalizer: spaced })).toHaveLength(1);
		const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1);
		expect(rows.map((row) => spaced(row.textContent))).toEqual(['27 déc.40,00 €', '28 déc.0,00 €', '29 déc.130,00 €']);
	});

	it('names a week by its Monday', async () => {
		render(SalesChart, { bars: [{ start: '2026-12-21', amount: 9000 }], currency: 'EUR', by: 'week' });
		await fireEvent.focus(screen.getByRole('slider'));
		expect(reading()).toBe('semaine du 21 déc. : 90,00 €');
	});
});

describe('Bilan', () => {
	const seating = (eventId: string, arrived: number): BilanSeatingRow => ({
		eventId, date: '2026-12-20', kind: 'dinner', booked: 10, arrived, noShows: 10 - arrived, walkInGuests: 0, compGuests: 0, totalCapacity: 20,
	});
	const event = (id: string, titleFr: string, arrived: number) => ({
		id, titleFr, titleEn: null, lastSeatingEnd: new Date('2026-12-20T22:00:00Z'), summary: summarizeEvent([seating(id, arrived)]), money: [],
	});

	it('says « Pointage non utilisé », and leaves that Event out of the totals of the rates', () => {
		render(Bilan, { data: { periode: 'tout', events: [event('a', 'Braises', 8), event('b', 'Fournée', 0)], averages: [] } as never });
		const table = () => within(screen.getAllByRole('table')[0]); // the cards say it again
		const line = (title: string) => spaced(table().getByRole('link', { name: title }).closest('tr')!.textContent);
		expect(line('Fournée')).toContain('Pointage non utilisé');
		expect(line('Braises')).not.toContain('Pointage non utilisé');
		const total = spaced(table().getByText('Total').closest('tr')!.textContent);
		expect(total).toContain('40 % sur 1 événement20 % sur 1 événement');
	});
});

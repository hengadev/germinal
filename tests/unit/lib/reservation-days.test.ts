import { describe, expect, it } from 'vitest';
import { dayGroups, type ArrangedReservation } from '../../../src/lib/utils/reservation-arrange.ts';

const NOW = new Date('2026-12-30T17:00:00Z');
const row = (id: string, start: string, changes: Partial<ArrangedReservation> = {}): ArrangedReservation => ({
	id, guestName: id, guestEmail: null, sessionTitle: '', seatingTitle: '', seatingId: 's', status: 'confirmed', currency: 'EUR', balanceSettledAmount: 0, giftCardPaidAtDoor: 0,
	createdAt: new Date('2026-12-20T09:00:00Z'), startTime: new Date(start), endTime: new Date(new Date(start).getTime() + 2 * 3600_000),
	timeZone: 'Europe/Paris', ...changes,
});

describe('the days a list of Reservations stands under', () => {
	it('names the day of the meal and counts all that matches, not the page', () => {
		const rows = [row('a', '2026-12-30T18:00:00Z'), row('b', '2026-12-30T20:15:00Z'), row('c', '2026-12-31T18:00:00Z')];
		const days = dayGroups(rows, { search: '', sort: null }, NOW)!;
		expect(rows.map(days.keyOf)).toEqual(['next 2026-12-30', 'next 2026-12-30', 'next 2026-12-31']);
		expect(days.groups).toEqual({
			'next 2026-12-30': { label: 'Mer. 30 décembre', count: 2 },
			'next 2026-12-31': { label: 'Jeu. 31 décembre', count: 1 },
		});
	});

	it('keeps the lunch that is over apart from the dinner to come, the same day', () => {
		const rows = [row('dinner', '2026-12-30T18:00:00Z'), row('lunch', '2026-12-30T11:00:00Z')];
		const days = dayGroups(rows, { search: '', sort: null }, NOW)!;
		expect(rows.map(days.keyOf)).toEqual(['next 2026-12-30', 'past 2026-12-30']);
		expect(Object.values(days.groups).map((group) => group.count)).toEqual([1, 1]);
	});

	it('reads the day on the clock of the Event, and says the year when it is another one', () => {
		const rows = [row('tokyo', '2027-01-01T16:00:00Z', { timeZone: 'Asia/Tokyo' })];
		expect(Object.values(dayGroups(rows, { search: '', sort: null }, NOW)!.groups)).toEqual([{ label: 'Sam. 2 janvier 2027', count: 1 }]);
	});

	it('goes by the day of the booking, in Paris, with « Dernières réservations »', () => {
		const rows = [row('a', '2026-12-30T18:00:00Z', { createdAt: new Date('2026-12-29T23:30:00Z') }), row('b', '2026-12-31T18:00:00Z')];
		const days = dayGroups(rows, { search: '', sort: 'booked' }, NOW)!;
		expect(rows.map(days.keyOf)).toEqual(['2026-12-30', '2026-12-20']);
		expect(days.groups['2026-12-30']).toEqual({ label: 'Réservées le 30 décembre', count: 1 });
	});

	it('is nothing with a search: the closest come first, whatever their day', () => {
		expect(dayGroups([row('a', '2026-12-30T18:00:00Z')], { search: 'olsen', sort: null }, NOW)).toBeNull();
	});
});

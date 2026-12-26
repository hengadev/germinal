import { describe, expect, it } from 'vitest';
import { noteCount, currentSeatingId, seatsLeftLabel, servicesOf, covers, seatingGuestTotal, partiesWithNotes } from '#lib/components/staff/arrivees/helpers.ts';
import type { DayGuestList, DayGuestSeating } from '#lib/server/services/day-guest-list.ts';

function seating(id: string, overrides: Partial<DayGuestSeating> = {}): DayGuestSeating {
	return {
		id,
		serviceId: 'svc-1',
		serviceKind: 'lunch',
		titleFr: null,
		titleEn: null,
		startTime: '2025-06-01T12:00:00.000Z',
		endTime: '2025-06-01T13:30:00.000Z',
		booked: 0,
		totalCapacity: null,
		availableCapacity: null,
		bookingsClosed: false,
		parties: [],
		...overrides,
	};
}

describe('noteCount', () => {
	it('counts the parties with Dietary Requirements across the whole Day', () => {
		const list: DayGuestList = {
			day: '2025-06-01',
			seatings: [
				seating('a', {
					parties: [
						{ dietaryRequirements: 'Végétarien' },
						{ dietaryRequirements: '   ' },
						{ dietaryRequirements: null },
						{ guestName: 'Sans note' },
					],
				}),
				seating('b', { serviceId: 'svc-2', serviceKind: 'dinner', parties: [{ dietaryRequirements: 'Sans gluten' }] }),
			],
		};
		expect(noteCount(list)).toBe(2);
	});

	it('is zero with no seatings', () => {
		expect(noteCount({ day: '2025-06-01', seatings: [] })).toBe(0);
	});
});

describe('seatingGuestTotal', () => {
	it('sums the party quantities, missing quantity counted as 0', () => {
		const s = seating('a', {
			parties: [{ quantity: 4 }, { quantity: 2 }, {}, { quantity: 0 }]
		});
		expect(seatingGuestTotal(s)).toBe(6);
	});

	it('is zero with no parties', () => {
		expect(seatingGuestTotal(seating('a'))).toBe(0);
	});
});

describe('partiesWithNotes', () => {
	it('keeps only parties with a non-blank Dietary Requirement', () => {
		const withNote = { dietaryRequirements: 'Végétarien' };
		const s = seating('a', {
			parties: [withNote, { dietaryRequirements: '   ' }, { dietaryRequirements: null }, { guestName: 'Sans note' }]
		});
		expect(partiesWithNotes(s)).toEqual([withNote]);
	});
});

describe('seatsLeftLabel', () => {
	it.each([
		[13, 24, '11 places libres'],
		[23, 24, '1 place libre'],
		[24, 24, 'Complet'],
		[25, 24, 'Complet, 1 personne de trop'],
		[26, 24, 'Complet, 2 personnes de trop'],
		[26, null, ''],
	])('%s booked of %s: « %s »', (booked, totalCapacity, said) => {
		expect(seatsLeftLabel(seating('a', { booked, totalCapacity }))).toBe(said);
	});
});

describe('covers', () => {
	it('pluralises', () => {
		expect(covers(1)).toBe('1 couvert');
		expect(covers(24)).toBe('24 couverts');
	});
});

describe('currentSeatingId', () => {
	const hours = (id: string, start: string, end: string) =>
		seating(id, { startTime: `2025-06-01T${start}:00.000Z`, endTime: `2025-06-01T${end}:00.000Z` });
	const seatings = [
		hours('lunch-12h', '12:00', '14:00'),
		hours('lunch-13h', '13:00', '15:00'),
		hours('dinner-20h', '20:00', '22:00'),
		hours('dinner-21h', '21:00', '23:00'),
	];
	const at = (time: string, list = seatings) => currentSeatingId(list, new Date(`2025-06-01T${time}:00.000Z`));

	it.each([
		['before the first meal, the first', '10:00', 'lunch-12h'],
		['during a meal, the hour under way', '12:30', 'lunch-12h'],
		['during two hours of the same meal, the last one started', '13:30', 'lunch-13h'],
		['while the last hour of a meal runs, that meal stays', '14:30', 'lunch-13h'],
		['once a meal is over, the next one', '15:00', 'dinner-20h'],
		['between two meals, the next one', '17:00', 'dinner-20h'],
		['during the last meal', '21:30', 'dinner-21h'],
		['after the last meal, the last one', '23:30', 'dinner-21h'],
	])('%s', (_when, time, expected) => {
		expect(at(time)).toBe(expected);
	});

	it('keeps an hour that runs longer than the one after it', () => {
		const long = [hours('long', '12:00', '15:00'), hours('short', '13:00', '14:00'), seatings[2]];
		expect(at('14:30', long)).toBe('long');
	});

	it('takes the next hour of the same meal once the first has ended', () => {
		const apart = [hours('12h', '12:00', '12:45'), hours('13h', '13:00', '14:00')];
		expect(at('12:50', apart)).toBe('13h');
	});

	it('is nothing without a Seating', () => {
		expect(currentSeatingId([], new Date())).toBe(null);
	});
});

describe('servicesOf', () => {
	it('groups the Seatings by Service, in order', () => {
		const services = servicesOf([
			seating('a', { serviceId: 'lunch', serviceKind: 'lunch' }),
			seating('b', { serviceId: 'dinner', serviceKind: 'dinner' }),
			seating('c', { serviceId: 'lunch', serviceKind: 'lunch' }),
		]);
		expect(services.map((s) => s.id)).toEqual(['lunch', 'dinner']);
		expect(services[0].seatings.map((s) => s.id)).toEqual(['a', 'c']);
	});
});

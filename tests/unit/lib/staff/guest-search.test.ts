/** The door finds a guest however the name is typed. */
import { describe, expect, it } from 'vitest';
import { matches } from '../../../../src/lib/components/staff/arrivees/helpers';

const guest = (guestName: string) => ({ guestName, guestEmail: 'invite@example.com', guestPhone: '+33 6 12 34 56 78' });

describe('the search of the guest list', () => {
	it.each([
		['helene', 'Hélène Faure'],
		['HÉLÈNE', 'Hélène Faure'],
		['martin paul', 'Paul Martin'],
		['paul  martin', 'Paul Martin'],
		['la rochefoucauld montbel', 'La Rochefoucauld-Montbel'],
		['marie charlotte', 'Marie-Charlotte Weber'],
	])('finds « %s »: %s', (typed, name) => {
		expect(matches(guest(name), typed)).toBe(true);
		expect(matches(guest('Greta Olsen'), typed)).toBe(false);
	});

	it('finds everyone while nothing is typed', () => {
		expect(matches(guest('Greta Olsen'), '  ')).toBe(true);
	});

	it('finds by phone number and by e-mail', () => {
		expect(matches(guest('Greta Olsen'), '612 34')).toBe(true);
		expect(matches(guest('Greta Olsen'), '+33 6 12')).toBe(true);
		expect(matches(guest('Greta Olsen'), 'invite@example.com')).toBe(true);
	});

	it.each(['061', '06 12', '06 12 34 56 78', '0612345678', '+33612345678', '0033 6 12 34'])(
		'finds « %s », however the number is typed',
		(typed) => {
			expect(matches(guest('Greta Olsen'), typed)).toBe(true);
			expect(matches({ ...guest('Greta Olsen'), guestPhone: '06.12.34.56.78' }, typed)).toBe(true);
		}
	);

	it('does not find everyone by the start that all numbers share', () => {
		expect(matches(guest('Greta Olsen'), '+33')).toBe(false);
		expect(matches(guest('Greta Olsen'), '07 12')).toBe(false);
	});

	it('finds nothing by what the viewer may not see', () => {
		expect(matches({ guestName: 'Greta Olsen' }, '612 34')).toBe(false);
		expect(matches({ guestName: 'Greta Olsen' }, 'invite@example.com')).toBe(false);
	});
});

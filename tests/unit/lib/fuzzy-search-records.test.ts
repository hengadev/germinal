import { describe, it, expect } from 'vitest';
import { fuzzyFilter, type Searchable } from '#lib/utils/fuzzy-search.ts';

const GUESTS = [
	{
		name: 'Clémence Rault',
		email: 'clemence.rault@example.com',
		phone: '+33612345678',
		event: ['Table d’hiver', 'Winter table'],
		id: '606aa1b0-1111-4222-8333-444455556666',
	},
	{
		name: 'Étienne Vasseur',
		email: 'ev@example.com',
		phone: '07 98 76 54 32',
		event: ['Dîner d’été', 'Summer dinner'],
		id: '9fe12c44-1111-4222-8333-444455556666',
	},
	{
		name: 'Paul Martin',
		email: 'paul.martin@example.com',
		phone: '+41 79 123 45 67',
		event: ['Dîner d’été', 'Summer dinner'],
		id: 'ab34cd56-1111-4222-8333-444455556666',
	},
	{
		name: 'Hélène Marchetti',
		email: 'helene@marchetti.fr',
		phone: null,
		event: ['Table d’hiver', 'Winter table'],
		id: 'c0ffee00-1111-4222-8333-444455556666',
	},
	{
		name: 'Céramiste Garrigue Philippe',
		email: 'pg@example.com',
		phone: null,
		event: ['Atelier', 'Workshop'],
		id: 'd1d2d3d4-1111-4222-8333-444455556666',
	},
];

const fields = (g: (typeof GUESTS)[number]): Searchable => ({
	text: [g.name, g.email, ...g.event],
	phones: [g.phone],
	codes: [g.id],
});
const search = (query: string) => fuzzyFilter(GUESTS, query, fields).map((g) => g.name);

describe('the search of a list of people', () => {
	it.each([
		['clemence rault', 'Clémence Rault'],
		['vasseur etienne', 'Étienne Vasseur'],
		['martin paul', 'Paul Martin'],
		['606AA1B0', 'Clémence Rault'],
		['606aa1b0-1111-4222-8333-444455556666', 'Clémence Rault'],
		['06 12', 'Clémence Rault'],
		['0612', 'Clémence Rault'],
		['+336 12', 'Clémence Rault'],
		['0033 6 12 34', 'Clémence Rault'],
		['+33 7 98', 'Étienne Vasseur'],
		['+41 79 123', 'Paul Martin'],
		['76 54 32', 'Étienne Vasseur'],
		['helene marchetti', 'Hélène Marchetti'],
		['Marchetti Hélène', 'Hélène Marchetti'],
		['ceramiste', 'Céramiste Garrigue Philippe'],
		['garrigue philippe', 'Céramiste Garrigue Philippe'],
	])('finds « %s »', (query, name) => {
		expect(search(query)).toEqual([name]);
	});

	it.each(['hiver', 'winter'])('finds an Event by « %s »', (query) => {
		expect(search(query)).toEqual(['Clémence Rault', 'Hélène Marchetti']);
	});

	it('finds nobody when one word of two is wrong', () => {
		expect(search('clemence vasseur')).toEqual([]);
	});

	it.each(['', '   '])('keeps the whole list for « %s »', (query) => {
		expect(search(query)).toHaveLength(GUESTS.length);
	});

	it('forgives one typing mistake in a name', () => {
		expect(search('vaseur')).toEqual(['Étienne Vasseur']);
	});

	it.each(['606AA1B1', '606A11B0', '06 13 34', '+33 6 12 35', '12345670'])('never takes « %s » for a number nearly right', (query) => {
		expect(search(query)).toEqual([]);
	});

	it('takes a number inside a text for itself only', () => {
		const items = ['Édition 2026', 'Édition 2027'];
		expect(fuzzyFilter(items, '2027', (i) => [i])).toEqual(['Édition 2027']);
	});

	it('takes a gift card code with or without its separators, from the start of a group', () => {
		const code = 'GERMAB12CD34';
		const found = (query: string) =>
			fuzzyFilter([code], query, (c) => ({ text: [], codes: [c, c.slice(4), c.slice(8)] })).length;
		for (const query of ['GERM-AB12-CD34', 'germ ab12 cd34', 'GERMAB12CD34', 'AB12-CD34', 'CD34']) {
			expect(found(query), query).toBe(1);
		}
		expect(found('GERM-AB12-CD35')).toBe(0);
		expect(found('B12C')).toBe(0);
	});

	it('puts the closest first', () => {
		const items = ['Jeanne Dupaul', 'Paul Martin'];
		expect(fuzzyFilter(items, 'paul', (i) => [i])).toEqual(['Paul Martin', 'Jeanne Dupaul']);
	});
});

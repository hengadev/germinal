// @vitest-environment node
/**
 * Phone numbers as people write them, and the one form a text message leaves
 * with. A number wrongly turned is a text that nobody gets, and nobody hears
 * about it.
 */
import { describe, expect, it } from 'vitest';
import { internationalPhone, phoneProblem, readablePhone, textablePhone } from '../../../src/lib/utils/phone';

describe('internationalPhone', () => {
	it.each([
		'06 12 34 56 78',
		'06.12.34.56.78',
		'06-12-34-56-78',
		'0612345678',
		'+33 6 12 34 56 78',
		'0033 6 12 34 56 78',
		'00 33 6 12 34 56 78',
		'+33 (0)6 12 34 56 78',
		'+33 06 12 34 56 78',
		'(+33) 6 12 34 56 78',
		// As an address book copies it: marks and spaces that do not show.
		'\u202a+33 6 12 34 56 78\u202c',
		'06\u00a012\u202f34\u00a056\u00a078',
	])('%s is the French number +33612345678', (typed) => {
		expect(internationalPhone(typed)).toBe('+33612345678');
	});

	it.each([
		['01 42 68 53 00', '+33142685300'],
		['+44 7700 900123', '+447700900123'],
		['+44 (0)7700 900123', '+447700900123'],
		['0044 (0)7700 900123', '+447700900123'],
		['+1 (555) 123-4567', '+15551234567'],
		// In Italy the first 0 is part of the number.
		['+39 06 1234 5678', '+390612345678'],
	])('%s is %s', (typed, number) => {
		expect(internationalPhone(typed)).toBe(number);
	});

	it.each([
		['a number cut short', '12'],
		['one digit missing', '06 12 34 56 7'],
		['one digit too many', '06 12 34 56 789'],
		['one digit missing, with the country', '+33 6 12 34 56'],
		['the country alone', '+33'],
		['no 0 and no country', '612345678'],
		['the country without its +', '33612345678'],
		['a British number without its country', '07700 900123'],
		['an American number without its country', '555 123 4567'],
		['zeros', '0000000000'],
		['a name beside it', '06 12 34 56 78 (Paul)'],
		['two numbers', '06 12 34 56 78 / 07 12 34 56 78'],
		['more than the database keeps', '06 12 34 56 78'.padEnd(60)],
		['nothing', ''],
	])('%s is not a number', (_what, typed) => {
		expect(internationalPhone(typed)).toBeNull();
	});
});

describe('textablePhone', () => {
	it.each([
		['06 12 34 56 78', '+33612345678'],
		['07 12 34 56 78', '+33712345678'],
		['+44 7700 900123', '+447700900123'],
	])('a text can leave for %s', (typed, number) => {
		expect(textablePhone(typed)).toBe(number);
	});

	it.each(['01 42 68 53 00', '+33 9 72 12 34 56', '12', ''])('no text can reach « %s »', (typed) => {
		expect(textablePhone(typed)).toBeNull();
	});
});

describe('readablePhone', () => {
	it('groups a French number two by two, and never cuts it at the end of a line', () => {
		expect(readablePhone('+33612345678')).toBe('+33\u00a06\u00a012\u00a034\u00a056\u00a078');
	});

	it('leaves the number of another country whole', () => {
		expect(readablePhone('+447700900123')).toBe('+447700900123');
	});
});

describe('phoneProblem', () => {
	/** As it is read: without the spaces that only keep a number on one line. */
	const problem = (...asked: Parameters<typeof phoneProblem>) => phoneProblem(...asked)?.replaceAll('\u00a0', ' ');

	it('has nothing to say of a number that works, or of none when none is needed', () => {
		for (const typed of ['', '   ', '06.12.34.56.78', '01 42 68 53 00', '+44 7700 900123']) expect(problem(typed)).toBeUndefined();
	});

	it('shows how a number is written, here and from elsewhere, and both examples work', () => {
		const said = problem('12')!;
		expect(said).toBe('Numéro non valide. Exemples : 06 12 34 56 78, +44 7700 900123');
		for (const example of said.split(' : ')[1].split(', ')) expect(problem(example, true)).toBeUndefined();
	});

	it('asks for a mobile when a text is to leave', () => {
		expect(problem('', true)).toBe('Il faut un numéro de mobile pour envoyer un SMS.');
		expect(problem('01 42 68 53 00', true)).toBe('Un fixe ne reçoit pas de SMS : il faut un mobile.');
		expect(problem('12', true)).toMatch(/^Numéro non valide\./);
		expect(problem('06 12 34 56 78', true)).toBeUndefined();
	});
});

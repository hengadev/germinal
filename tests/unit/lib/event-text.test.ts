import { describe, it, expect } from 'vitest';
import { adminEventTitle, firstSentence, localizedText } from '../../../src/lib/utils/event-text';

describe('localizedText', () => {
	it('gives the text in the visitor’s language', () => {
		expect(localizedText('Dinner', 'Dîner', 'en')).toBe('Dinner');
		expect(localizedText('Dinner', 'Dîner', 'fr')).toBe('Dîner');
	});

	it('falls back to the other language when one is missing', () => {
		expect(localizedText(null, 'Dîner', 'en')).toBe('Dîner');
		expect(localizedText('  ', 'Dîner', 'en')).toBe('Dîner');
		expect(localizedText('Dinner', undefined, 'fr')).toBe('Dinner');
	});

	it('is empty when both are missing', () => {
		expect(localizedText(null, null, 'fr')).toBe('');
	});
});

describe('adminEventTitle', () => {
	it('shows « Sans titre » for an untitled Draft', () => {
		expect(adminEventTitle({ titleEn: null, titleFr: null })).toBe('Sans titre');
		expect(adminEventTitle({ titleEn: '', titleFr: ' ' })).toBe('Sans titre');
	});

	it('shows the French title otherwise, the English one when only it is set', () => {
		expect(adminEventTitle({ titleEn: 'Harvest Dinner', titleFr: 'Dîner des Moissons' })).toBe('Dîner des Moissons');
		expect(adminEventTitle({ titleEn: 'Harvest Dinner', titleFr: null })).toBe('Harvest Dinner');
	});
});

describe('firstSentence', () => {
	it('splits after the first full stop followed by a space', () => {
		expect(firstSentence('Une rencontre intime. Ouvrez un projet.')).toEqual({
			first: 'Une rencontre intime.',
			rest: 'Ouvrez un projet.'
		});
	});

	it('takes !, ? and a stop at the very end', () => {
		expect(firstSentence('Bravo ! Suite.')).toEqual({ first: 'Bravo !', rest: 'Suite.' });
		expect(firstSentence('Vraiment ? Oui.')).toEqual({ first: 'Vraiment ?', rest: 'Oui.' });
		expect(firstSentence('Une seule phrase.')).toEqual({ first: 'Une seule phrase.', rest: '' });
	});

	it('keeps a paragraph with no mark whole, and trims it', () => {
		expect(firstSentence('  sans ponctuation  ')).toEqual({ first: 'sans ponctuation', rest: '' });
		expect(firstSentence('')).toEqual({ first: '', rest: '' });
	});

	it('does not treat the ellipsis character as a mark', () => {
		expect(firstSentence('Une pensée… la suite.')).toEqual({ first: 'Une pensée… la suite.', rest: '' });
	});

	it('does not split inside a word', () => {
		expect(firstSentence('Version 1.5 du projet. Fin.')).toEqual({ first: 'Version 1.5 du projet.', rest: 'Fin.' });
	});
});

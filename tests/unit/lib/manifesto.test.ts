import { describe, it, expect } from 'vitest';
import { emphasisOf, projectsShown } from '../../../src/lib/components/manifesto/manifesto';
import type { ManifestoPhoto } from '../../../src/lib/types/manifesto';

function photo(id: string, eventId: string, titleFr: string, titleEn: string | null, year: string): ManifestoPhoto {
	return { id, type: 'image', url: `/${id}.jpg`, altEn: null, altFr: null, eventId, titleEn, titleFr, year };
}

describe('projectsShown', () => {
	const photos = [
		photo('a', 'mo', 'THE MÖ DINNER', null, '2026'),
		photo('b', 'mn', 'Marché Noir', 'Black Market', '2025'),
		photo('c', 'mo', 'THE MÖ DINNER', null, '2026'),
		photo('d', 'mn', 'Marché Noir', 'Black Market', '2025'),
	];

	it('names each project once, in the order its photographs appear', () => {
		expect(projectsShown(photos, 'fr')).toEqual([
			{ title: 'THE MÖ DINNER', year: '2026' },
			{ title: 'Marché Noir', year: '2025' },
		]);
	});

	it('names a project in the language of the page', () => {
		expect(projectsShown(photos, 'en').map((project) => project.title)).toEqual(['THE MÖ DINNER', 'Black Market']);
	});

	it('names nothing without photographs', () => {
		expect(projectsShown([], 'fr')).toEqual([]);
	});
});

describe('emphasisOf', () => {
	it('cuts a text at its key words', () => {
		expect(emphasisOf('Nous en proposons [[toujours plusieurs]]. Avec eux, [[les personnes]].')).toEqual([
			{ text: 'Nous en proposons ', strong: false },
			{ text: 'toujours plusieurs', strong: true },
			{ text: '. Avec eux, ', strong: false },
			{ text: 'les personnes', strong: true },
			{ text: '.', strong: false },
		]);
	});

	it('keeps a text without key words whole', () => {
		expect(emphasisOf('Une première idée suffit.')).toEqual([{ text: 'Une première idée suffit.', strong: false }]);
	});

	it('starts on a key word when the text does', () => {
		expect(emphasisOf('[[Toujours]] plusieurs.')).toEqual([
			{ text: 'Toujours', strong: true },
			{ text: ' plusieurs.', strong: false },
		]);
	});
});

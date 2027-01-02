import { describe, it, expect } from 'vitest';
import { projectsShown } from '../../../src/lib/components/manifesto/manifesto';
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

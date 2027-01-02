import { getAllEvents } from '#lib/server/services/events.ts';
import { eventPhotosOf } from '#lib/utils/event-photos.ts';
import type { PageServerLoad } from './$types';
import type { EventWithMedia } from '#lib/types/events.ts';
import type { ManifestoPhoto } from '#lib/types/manifesto.ts';

const PHOTOS_LIMIT = 4;

/**
 * Under its card, the manifesto shows what Germinal has made: four Event
 * Photos of the Portfolio projects, dealt one project at a time so that
 * two photographs of the same project never follow each other while
 * others remain. The page is on black (darkPage), as the list of projects.
 */
export const load: PageServerLoad = async () => {
	let projects: EventWithMedia[] = [];
	try {
		const { data } = await getAllEvents({ listedOnly: true, portfolioOnly: true, page: 1, limit: 100 });
		projects = data as EventWithMedia[];
	} catch {
		// Without the database (mock data), the page reads without photographs.
	}

	const piles = projects.map((event) =>
		eventPhotosOf(event.media)
			.filter((medium) => medium.type === 'image')
			.map(
				(medium): ManifestoPhoto => ({
					id: medium.id,
					type: medium.type,
					url: medium.url,
					altEn: medium.altEn ?? null,
					altFr: medium.altFr ?? null,
					eventId: event.id,
					titleEn: event.titleEn,
					titleFr: event.titleFr,
					year: event.startDate ? String(new Date(event.startDate).getUTCFullYear()) : '',
				})
			)
	);
	const photos: ManifestoPhoto[] = [];
	for (let round = 0; photos.length < PHOTOS_LIMIT && piles.some((pile) => pile.length > round); round++) {
		for (const pile of piles) if (pile[round] && photos.length < PHOTOS_LIMIT) photos.push(pile[round]);
	}
	return { photos, darkPage: true };
};

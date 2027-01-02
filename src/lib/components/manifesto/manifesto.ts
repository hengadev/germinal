// What the Manifesto and the home page share: the manifesto's points, the
// three disciplines, and a photograph's caption.
import { localizedText } from '#lib/utils/event-text.ts';
import type { ManifestoPhoto } from '#lib/types/manifesto.ts';

/** The manifesto's points, in the order the card reads them. */
export const MANIFESTO_POINTS = ['fromYou', 'classic', 'paths', 'places', 'detail', 'teams'] as const;

/** The disciplines the home page lists. */
export const DISCIPLINES = [
	{ key: 'artDirection', anchor: 'art-direction' },
	{ key: 'scenography', anchor: 'scenography' },
	{ key: 'production', anchor: 'production' },
] as const;

export const POINTS = [1, 2, 3, 4] as const;

export function photoTitle(photo: ManifestoPhoto, locale: string | null | undefined): string {
	return localizedText(photo.titleEn, photo.titleFr, locale);
}

/** The projects a row of photographs shows, each named once, in the order they appear. */
export function projectsShown(photos: ManifestoPhoto[], locale: string | null | undefined): { title: string; year: string }[] {
	const seen = new Set<string>();
	const projects: { title: string; year: string }[] = [];
	for (const photo of photos) {
		if (seen.has(photo.eventId)) continue;
		seen.add(photo.eventId);
		projects.push({ title: photoTitle(photo, locale), year: photo.year });
	}
	return projects;
}

/**
 * Gilda Display sets the apostrophe over the accent of the letter after it
 * (« n’êtes »): a hair space keeps them apart.
 */
export function apostrophes(text: string): string {
	return text.replace(/’(?=[àâäéèêëîïôöùûüÀÂÄÉÈÊËÎÏÔÖÙÛÜ])/g, '’\u200A');
}

/**
 * A text cut at its key words, which the locale sets between [[ and ]]: the
 * manifesto prints them in ink inside gray text, so that a point reads at a
 * glance.
 */
export function emphasisOf(text: string): { text: string; strong: boolean }[] {
	return text
		.split(/\[\[(.*?)\]\]/)
		.map((part, i) => ({ text: part, strong: i % 2 === 1 }))
		.filter((part) => part.text !== '');
}

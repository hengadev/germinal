/**
 * An Event's texts may be missing (ADR 0008, issue 036): a Draft is saved
 * with nothing required, and publishing is never refused. These helpers keep
 * every page rendering whatever is missing.
 */

/** Shown in the admin for an Event without a title. */
export const UNTITLED_EVENT = 'Sans titre';

/**
 * A bilingual text in the visitor's language, falling back to the other
 * language, then to an empty string.
 */
export function localizedText(
	en: string | null | undefined,
	fr: string | null | undefined,
	locale: string | null | undefined
): string {
	const [preferred, other] = locale === 'fr' ? [fr, en] : [en, fr];
	return (preferred?.trim() ? preferred : other?.trim() ? other : '') ?? '';
}

/** The admin's name for an Event: its French title (the admin is in
 * French), else its English one, else « Sans titre ». */
export function adminEventTitle(event: { titleEn?: string | null; titleFr?: string | null }): string {
	return event.titleFr?.trim() || event.titleEn?.trim() || UNTITLED_EVENT;
}

/**
 * A paragraph's first sentence: up to and including the first « . », « ! »
 * or « ? » followed by a space or the end, and the rest. A paragraph with no
 * such mark is all first sentence.
 */
export function firstSentence(paragraph: string): { first: string; rest: string } {
	const text = (paragraph ?? '').trim();
	const end = /[.!?](?=\s|$)/.exec(text);
	if (!end) return { first: text, rest: '' };
	const cut = end.index + 1;
	return { first: text.slice(0, cut), rest: text.slice(cut).trim() };
}

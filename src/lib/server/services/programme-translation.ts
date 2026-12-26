import type { EventTextFields } from './event-draft';
import { followFrench, type EnglishResult, type FrenchEnglishPair } from './event-translation';
import type { Translator } from './translator';
import {
	parseCollaborators,
	parseTimings,
	type CollaboratorLine,
	type TimingLine,
} from '#lib/utils/programme-lines.ts';

/**
 * The English of the programme's roles and time labels, generated from the
 * French on save like the Event's other texts (event-translation.ts).
 */

/**
 * Each posted line's saved one, to tell an English typed in this save from
 * one kept while its French changed. Lines carry no id: `sameness` lists
 * what makes two lines the same, closest first, then the place in the list.
 */
function savedLines<L>(posted: readonly L[], stored: readonly L[], sameness: ((line: L) => string)[]) {
	const free = new Set(stored.keys());
	const found: (L | undefined)[] = posted.map(() => undefined);
	for (const same of [...sameness, null]) {
		posted.forEach((line, i) => {
			if (found[i]) return;
			const at = same
				? [...free].find((j) => same(stored[j]) !== '' && same(stored[j]) === same(line))
				: free.has(i) ? i : undefined;
			if (at === undefined) return;
			free.delete(at);
			found[i] = stored[at];
		});
	}
	return found;
}

/**
 * The text fields with each posted programme line's English. Lists the tab
 * does not post are left alone.
 */
export async function fillProgrammeEnglish(
	fields: EventTextFields,
	stored: EventTextFields,
	translator: Translator | null
): Promise<EnglishResult<EventTextFields>> {
	const collaborators = fields.collaborators ? parseCollaborators(fields.collaborators) : [];
	const timings = fields.timings ? parseTimings(fields.timings) : [];

	const savedCollaborators = savedLines<CollaboratorLine>(collaborators, parseCollaborators(stored.collaborators), [
		(line) => (line.name && line.role ? `${line.name}\n${line.role}` : ''),
		(line) => line.name,
	]);
	const savedTimings = savedLines<TimingLine>(timings, parseTimings(stored.timings), [
		(line) => (line.label && line.time ? `${line.label}\n${line.time}` : ''),
		(line) => line.label,
		(line) => line.time,
	]);

	const pair = (fr: string, en: string, storedFr = '', storedEn = ''): FrenchEnglishPair => ({
		fr: fr.trim() ? fr : null,
		en: en.trim() ? en : null,
		storedFr: storedFr.trim() ? storedFr : null,
		storedEn: storedEn.trim() ? storedEn : null,
	});
	const english = await followFrench(
		[
			...collaborators.map((line, i) => pair(line.role, line.roleEn, savedCollaborators[i]?.role, savedCollaborators[i]?.roleEn)),
			...timings.map((line, i) => pair(line.label, line.labelEn, savedTimings[i]?.label, savedTimings[i]?.labelEn)),
		],
		translator
	);

	const value: EventTextFields = { ...fields };
	if (fields.collaborators) {
		value.collaborators = collaborators.length
			? JSON.stringify(collaborators.map((line, i) => ({ ...line, roleEn: english.value[i] ?? '' })))
			: null;
	}
	if (fields.timings) {
		value.timings = timings.length
			? JSON.stringify(timings.map((line, i) => ({ ...line, labelEn: english.value[collaborators.length + i] ?? '' })))
			: null;
	}
	return { ...english, value };
}

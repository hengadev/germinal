/**
 * The lines of an Event's programme — its Collaborators and timings, each
 * list stored as JSON on the Event. A line may be saved half written: « À
 * vérifier » says what it lacks and the public site leaves it out.
 */

export interface CollaboratorLine {
	/** Blank for a person or organization that is not a Talent. */
	talentId: string;
	name: string;
	role: string;
	roleEn: string;
}

export interface TimingLine {
	label: string;
	time: string;
	labelEn: string;
}

const string = (value: unknown) => (typeof value === 'string' ? value : '');

function entries(json: string | null | undefined): Record<string, unknown>[] {
	try {
		const list: unknown = json ? JSON.parse(json) : [];
		return Array.isArray(list) ? list.filter((entry) => typeof entry === 'object' && entry !== null) : [];
	} catch {
		return [];
	}
}

/** A line with nothing written is not a line: it is neither saved nor listed. */
export const isBlankCollaborator = (line: CollaboratorLine) => !line.name.trim() && !line.role.trim();
export const isBlankTiming = (line: TimingLine) => !line.label.trim() && !line.time.trim();

export function parseCollaborators(json: string | null | undefined): CollaboratorLine[] {
	return entries(json)
		.map((entry) => ({
			talentId: string(entry.talentId),
			name: string(entry.name),
			role: string(entry.role),
			roleEn: string(entry.roleEn),
		}))
		.filter((line) => !isBlankCollaborator(line));
}

export function parseTimings(json: string | null | undefined): TimingLine[] {
	return entries(json)
		.map((entry) => ({ label: string(entry.label), time: string(entry.time), labelEn: string(entry.labelEn) }))
		.filter((line) => !isBlankTiming(line));
}

/**
 * The English a save made (generated from the French), taken into the lines
 * on screen. `sent` are the lines as posted, in order, and `saved` is what
 * came back in the same order; an English edited since is kept.
 */
export function adoptLineEnglish<F extends string, L extends { key: number } & Record<F, string>>(
	lines: L[],
	sent: readonly L[],
	saved: readonly Record<F, string>[],
	field: F
): void {
	sent.forEach((posted, i) => {
		const line = lines.find((l) => l.key === posted.key);
		if (line && saved[i] && line[field] === posted[field]) line[field] = saved[i][field] as L[F];
	});
}

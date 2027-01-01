/**
 * The projects each Talent is credited on (issue 092): an Event credits a
 * Talent when its Collaborators hold the Talent's id. Pure: the server
 * passes the Events the public may see (with their Visual or project cover
 * as `coverMedia`), this returns the credits per Talent id.
 */

export interface CreditCover {
	url: string;
	type: string;
	altEn: string | null;
	altFr: string | null;
}

/** An Event as the credits read it. `isPortfolio` false means « to come ». */
export interface CreditEvent {
	id: string;
	titleEn: string | null;
	titleFr: string | null;
	startDate: Date | string | null;
	endDate: Date | string | null;
	timeZone: string;
	isPortfolio: boolean;
	collaborators?: string | null;
	coverMedia?: { url: string; type: string; altEn?: string | null; altFr?: string | null } | null;
}

export interface TalentCredit {
	eventId: string;
	titleEn: string | null;
	titleFr: string | null;
	startDate: Date | string | null;
	endDate: Date | string | null;
	timeZone: string;
	cover: CreditCover | null;
	upcoming: boolean;
	role: string;
	others: string[];
}

interface Collaborator {
	talentId: string | null;
	name: string;
	role: string;
}

/** The Collaborators, those without a name left out (keeps the Talent's id). */
function collaboratorsOf(json: string | null | undefined): Collaborator[] {
	try {
		const list = json ? JSON.parse(json) : [];
		if (!Array.isArray(list)) return [];
		return list
			.filter((c) => typeof c?.name === 'string' && c.name.trim())
			.map((c) => ({
				talentId: typeof c.talentId === 'string' && c.talentId ? c.talentId : null,
				name: c.name,
				role: typeof c.role === 'string' ? c.role : '',
			}));
	} catch {
		return [];
	}
}

function timeOf(date: Date | string | null): number {
	return date ? new Date(date).getTime() : 0;
}

/**
 * The credits per Talent id: to come first (soonest first), then past
 * (latest first). A Talent credited twice on one Event is counted once.
 */
export function creditsByTalent(events: readonly CreditEvent[]): Record<string, TalentCredit[]> {
	const byTalent: Record<string, TalentCredit[]> = {};
	for (const event of events) {
		const collaborators = collaboratorsOf(event.collaborators);
		const cover = event.coverMedia
			? { url: event.coverMedia.url, type: event.coverMedia.type, altEn: event.coverMedia.altEn ?? null, altFr: event.coverMedia.altFr ?? null }
			: null;
		const seen = new Set<string>();
		collaborators.forEach((c, index) => {
			if (!c.talentId || seen.has(c.talentId)) return;
			seen.add(c.talentId);
			const credit: TalentCredit = {
				eventId: event.id,
				titleEn: event.titleEn,
				titleFr: event.titleFr,
				startDate: event.startDate,
				endDate: event.endDate,
				timeZone: event.timeZone,
				cover,
				upcoming: !event.isPortfolio,
				role: c.role,
				others: collaborators.filter((_, i) => i !== index).map((o) => o.name),
			};
			(byTalent[c.talentId] ??= []).push(credit);
		});
	}
	for (const list of Object.values(byTalent)) {
		list.sort((a, b) => {
			if (a.upcoming !== b.upcoming) return a.upcoming ? -1 : 1;
			const diff = timeOf(a.startDate) - timeOf(b.startDate);
			return a.upcoming ? diff : -diff;
		});
	}
	return byTalent;
}

/** The translator the credit lines read (svelte-i18n's `$t`, or a test double). */
export type CreditWords = (id: string, options?: { values?: Record<string, string | number> }) => string;

/**
 * The other Collaborators of a project, as a sentence: « avec A, B et C »,
 * then, past three names, « avec A, B, C et 2 autres ». Empty when alone.
 */
export function withLine(names: readonly string[], t: CreditWords): string {
	if (names.length === 0) return '';
	const shown = names.length > 3 ? names.slice(0, 3) : [...names];
	const rest = names.length - shown.length;
	const and = t('talents.page.and');
	const list =
		rest > 0
			? `${shown.join(', ')} ${t('talents.andOthers', { values: { count: rest } })}`
			: shown.length === 1
				? shown[0]
				: `${shown.slice(0, -1).join(', ')} ${and} ${shown[shown.length - 1]}`;
	return t('talents.page.with', { values: { names: list } });
}

/** The role line of a project: « Cuisine · avec A, B et C ». */
export function creditLine(role: string, others: readonly string[], t: CreditWords): string {
	return [role.trim(), withLine(others, t)].filter(Boolean).join(' · ');
}

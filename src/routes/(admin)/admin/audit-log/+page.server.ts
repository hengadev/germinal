import { env } from '#lib/server/env.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);

	if (env.USE_MOCK_DATA) {
		// Mock mode - no database to read the Journal from.
		return { entries: [], next: null, total: 0, people: [], par: '', type: '', filtered: false };
	}

	const { countJournal, journalFilters, journalPeople, readJournal } = await import('#lib/server/services/journal.ts');
	const filters = journalFilters(url.searchParams);
	const [{ entries, next }, total, people] = await Promise.all([
		readJournal(filters),
		countJournal(filters),
		journalPeople(),
	]);

	return { entries, next, total, people, ...filters, filtered: Boolean(filters.par || filters.type) };
};

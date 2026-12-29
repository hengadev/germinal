import type { PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { listGuests } from '#lib/server/services/guest-summary.ts';
import { tagSuggestions } from '#lib/server/services/guest-notes.ts';
import { oneOf } from '#lib/utils/one-of.ts';

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);
	const search = url.searchParams.get('search')?.trim() ?? '';
	const sort = oneOf(url.searchParams.get('sort'), ['visits', 'amount']) || 'last-visit';
	const tags = await tagSuggestions();
	// A tag that nobody carries any more is not a filter.
	const given = url.searchParams.get('tag')?.trim().toLowerCase() ?? '';
	const tag = tags.find((known) => known.toLowerCase() === given) ?? '';
	const pageParam = parseInt(url.searchParams.get('page') ?? '1', 10);
	const page = Number.isFinite(pageParam) && pageParam > 0 ? pageParam : 1;

	const result = await listGuests({ search, sort, page, tag });
	// The Guest erasure (issue 055) redirects here with ?erased=1.
	const erased = url.searchParams.get('erased') === '1';
	return { ...result, search, sort, tag, erased, tags };
};

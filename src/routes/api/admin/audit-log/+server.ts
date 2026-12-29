import { json } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { journalFilters, readJournal } from '#lib/server/services/journal.ts';
import type { RequestHandler } from './$types';

/** « Afficher plus » : the lines that follow the last one shown, with the same filters. */
export const GET: RequestHandler = async ({ locals, url }) => {
	requireAdmin(locals);
	return json(await readJournal(journalFilters(url.searchParams), url.searchParams.get('apres') ?? undefined));
};

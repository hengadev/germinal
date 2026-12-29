import type { PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { listDemandes } from '#lib/server/services/contact.ts';
import { resolveDemandePeriod } from '#lib/utils/demande-period.ts';
import { oneOf } from '#lib/utils/one-of.ts';

/** A date as the fields give it; a year half typed is not one. */
const DATE = /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export const load: PageServerLoad = async ({ locals, url }) => {
	requireAdmin(locals);
	const given = (name: string) => url.searchParams.get(name)?.trim() ?? '';
	// What is none of the choices of a menu is not a filter: the address is written by hand too.
	const inquiryType = oneOf(given('type'), ['collaboration', 'new_project', 'join_roster', 'private_event', 'other']);
	const status = oneOf(given('status'), ['new', 'discussing', 'quote_sent', 'confirmed', 'lost']);
	const period = oneOf(given('period'), ['today', '7d', '30d', 'custom']);
	const linked = oneOf(given('linked'), ['yes', 'no']);
	const sort = oneOf(given('sort'), ['oldest', 'modified']);
	const search = given('search');
	const from = DATE.test(given('from')) ? given('from') : '';
	const to = DATE.test(given('to')) ? given('to') : '';

	// A custom period waits for its two dates.
	const waiting = period === 'custom' && !(from && to);
	const range = resolveDemandePeriod(waiting ? '' : period, new Date(), from, to);

	const demandes = await listDemandes({
		inquiryType,
		status,
		search,
		receivedFrom: range.from,
		receivedTo: range.to,
		linked,
		sort
	});

	const filtered = Boolean(inquiryType || status || search || linked || (period && !waiting));
	return { demandes, inquiryType, status, search, period, from, to, linked, sort, filtered };
};

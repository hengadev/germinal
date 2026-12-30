import { env } from '#lib/server/env.ts';
import { fail } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { PageServerLoad, Actions } from './$types';
import type { Telling } from '#lib/server/services/waitlist.ts';
import { oneOf } from '#lib/utils/one-of.ts';
import { plain } from '#lib/utils/french-dates.ts';
import { namesFr, REFUSAL_FR, type WaitingLine } from '#lib/utils/waitlist-line.ts';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const load: PageServerLoad = async ({ url, locals }) => {
	requireAdmin(locals);
	const status = oneOf(url.searchParams.get('notified'), ['pending', 'notified']);
	if (env.USE_MOCK_DATA) {
		return { lines: [] as WaitingLine[], seatings: [], filters: { session: '', notified: status } };
	}

	const { waitingLines } = await import('#lib/server/services/waitlist-lines.ts');
	const asked = url.searchParams.get('session') ?? '';
	const all = await waitingLines(UUID.test(asked) ? asked : undefined);

	// A Seating that is gone, or a value written by hand, is not a filter.
	const session = oneOf(asked, all.map((line) => line.id));
	const kept = (line: WaitingLine) => ({
		...line,
		people: line.people.filter(({ state }) => !status || (status === 'pending' ? state === 'waits' : state === 'told' || state === 'sending'))
	});

	return {
		lines: all
			.filter((line) => !session || line.id === session)
			.map(kept)
			.filter((line) => line.people.length > 0),
		seatings: all.map((line) => ({ id: line.id, title: plain(`${line.event} · ${line.day} · ${line.meal}`) })),
		filters: { session, notified: status }
	};
};

const entryIds = async (request: Request) =>
	(await request.formData()).getAll('entryIds').map(String).filter((id) => UUID.test(id));

const these = (names: string[], one: string, several: string) => (names.length > 1 ? several : one);

/** Whom the message did not reach, or may not have reached, and what becomes of them. */
function missed({ unknown, refused }: { unknown: string[]; refused: string[] }): string {
	return [
		refused.length &&
			`Le message n’est pas parti pour ${namesFr(refused)}. ${these(refused, 'Cette personne attend toujours.', 'Ces personnes attendent toujours.')}`,
		unknown.length &&
			`Pas de réponse pour ${namesFr(unknown)} : le message est peut-être parti. ${these(unknown, 'Cette personne ne sera pas prévenue une deuxième fois.', 'Ces personnes ne seront pas prévenues une deuxième fois.')}`
	]
		.filter(Boolean)
		.join(' ');
}

/** What an Admin reads of what their click did. */
function answer(telling: Telling, gone: string) {
	if (telling.refusal === 'gone') return fail(409, { error: gone });
	if (telling.refusal === 'no-room') {
		return fail(409, { error: 'Il n’y a plus assez de places libres : personne n’a été prévenu.' });
	}
	if (telling.refusal) return fail(409, { error: REFUSAL_FR[telling.refusal] });

	const { told } = telling;
	if (told.length === 0) return fail(502, { error: missed(telling) });
	return {
		success: true,
		message: told.length > 1 ? `${told.length} personnes prévenues` : '1 personne prévenue',
		missed: missed(telling)
	};
}

export const actions: Actions = {
	/** « Prévenir les prochains »: those the question named. */
	notifyNext: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const session = String(formData.get('session') ?? '');
		const named = formData.getAll('entryIds').map(String).filter((id) => UUID.test(id));
		if (!UUID.test(session) || named.length === 0) return fail(400, { error: 'Personne n’est choisi.' });

		const { tellNext } = await import('#lib/server/services/waitlist.ts');
		return answer(await tellNext(session, named), 'Personne n’a été prévenu : la liste a changé entre-temps.');
	},

	/** One person of the list. */
	notify: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = String(formData.get('entryId') ?? '');
		if (!UUID.test(id)) return fail(400, { error: 'Personne n’est choisi.' });

		const { tellOne } = await import('#lib/server/services/waitlist.ts');
		const telling = await tellOne(id, { evenFull: formData.get('evenFull') === 'yes' });
		return answer(telling, 'Cette personne n’attend plus : elle a été prévenue ou retirée entre-temps.');
	},

	/** Told in another way, by phone for example. */
	markNotified: async ({ request, locals }) => {
		requireAdmin(locals);
		const ids = await entryIds(request);
		if (ids.length === 0) return fail(400, { error: 'Personne n’est choisi.' });

		const { db } = await import('#lib/server/db/index.ts');
		const { waitlist } = await import('#lib/server/db/schema.ts');
		const { and, inArray, isNull } = await import('drizzle-orm');
		// The date of whoever was told already stays.
		await db.update(waitlist)
			.set({ notified: true, notifiedAt: new Date() })
			.where(and(inArray(waitlist.id, ids), isNull(waitlist.notifiedAt)));
		return { success: true, message: 'Marquée comme prévenue' };
	},

	delete: async ({ request, locals }) => {
		requireAdmin(locals);
		const ids = await entryIds(request);
		if (ids.length === 0) return fail(400, { error: 'Personne n’est choisi.' });

		const { db } = await import('#lib/server/db/index.ts');
		const { waitlist } = await import('#lib/server/db/schema.ts');
		const { inArray } = await import('drizzle-orm');
		await db.delete(waitlist).where(inArray(waitlist.id, ids));
		return { success: true, message: 'Demande supprimée' };
	},

	deleteExpired: async ({ locals }) => {
		requireAdmin(locals);
		const { db } = await import('#lib/server/db/index.ts');
		const { waitlist } = await import('#lib/server/db/schema.ts');
		const { and, lt, eq } = await import('drizzle-orm');
		await db.delete(waitlist).where(and(eq(waitlist.notified, true), lt(waitlist.expiresAt, new Date())));
		return { success: true, message: 'Demandes supprimées' };
	},
};

import { error } from '@sveltejs/kit';
import { createHash } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { reservations } from '#lib/server/db/schema.ts';
import { dayIsOverAt } from '#lib/staff/access.ts';
import { getStaffEventAccess } from '#lib/server/services/staff-portal.ts';
import { getDayGuestList } from '#lib/server/services/day-guest-list.ts';
import { scanParty } from '#lib/server/services/scan-party.ts';
import { signedInMark } from '#lib/server/signed-in-mark.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';

/**
 * Issue 060 — the Day's snapshot for the phone: every party of the Day,
 * with only the fields the viewer's permissions allow (same rules as the
 * guest list), and each ticket code as a SHA-256 hex hash — never the
 * code itself. Refused without the scan or manual Check-in permission,
 * and outside a Day.
 *
 * The phone is the person's own: the text of a diet never goes there, whatever they may
 * read, and the copy says until when, and by whom, it may be read.
 */
export const GET = async ({ locals, params, url }) => {
	if (!locals.user) throw error(401, 'Non authentifié');

	const access = await getStaffEventAccess(locals.user, params.id);
	if (!access.can('scan_check_in') && !access.can('manual_check_in')) {
		throw error(403, 'Permission de scan ou d’entrée manuelle requise.');
	}
	if (access.day === null) throw error(403, 'Aucun jour en cours.');

	const list = await getDayGuestList(access, params.id);
	if (!list) throw error(403, 'Liste des invités indisponible.');

	// The tokens of the Day's parties, read by Reservation id in one query;
	// only their hash leaves the server.
	const ids = list.seatings.flatMap((seating) =>
		seating.parties.flatMap((party) => (party.id ? [party.id] : []))
	);
	const rows = ids.length
		? await db
				.select({ id: reservations.id, token: reservations.accessToken })
				.from(reservations)
				.where(inArray(reservations.id, ids))
		: [];
	const hashById = new Map(
		rows.map((row: { id: string; token: string }) => [
			row.id,
			createHash('sha256').update(row.token, 'utf8').digest('hex')
		])
	);

	const copy = {
		account: locals.user.id,
		// What the page that opens without a server cannot ask it: whether this person is still
		// signed in, their name, the Event's, and how they let guests in.
		signedInMark: signedInMark(url, locals.user.id),
		firstName: locals.user.firstName,
		title: adminEventTitle(access.event),
		scans: access.can('scan_check_in'),
		admitsByHand: access.can('manual_check_in'),
		day: list.day,
		// An instant: the phone may be in another Time Zone than the Event.
		endsAt: dayIsOverAt(list.day, access.event.timeZone).toISOString(),
		takenAt: new Date().toISOString(),
		// The phone says the hour of an arrival it records without a network.
		timeZone: access.event.timeZone,
		seatings: list.seatings.map((seating) => ({
			id: seating.id,
			startTime: seating.startTime,
			parties: seating.parties.flatMap((party) => {
				const tokenHash = party.id ? hashById.get(party.id) : undefined;
				if (!tokenHash) return [];
				const door = { timeZone: access.event.timeZone, seatings: list.seatings, seatingId: seating.id };
				const { dietaryRequirements, dietaryDeclared, ...shown } = scanParty(party, door);
				return [{ ...shown, dietaryDeclared: dietaryDeclared || Boolean(dietaryRequirements?.trim()), tokenHash }];
			}),
		})),
	};
	// The browser would keep an answer of its own, which nothing erases.
	return Response.json(copy, { headers: { 'cache-control': 'private, no-store' } });
};

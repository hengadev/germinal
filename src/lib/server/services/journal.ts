/**
 * The Journal as it is read: a page of lines, newest first, each with its sentence and with
 * who did it. The names are read here, one request per kind for the whole page.
 */
import { and, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../db';
import {
	auditLog,
	contactSubmissions,
	events,
	eventSessions,
	giftCards,
	reservations,
	staffRoles,
	users,
} from '../db/schema';
import { FORMER_MEMBER_EMAIL_DOMAIN } from '../jobs/purge-personal-data';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { guestKeyFromEmail } from '#lib/utils/guest-email.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import {
	actorWithoutAccount,
	journalRefs,
	journalSentence,
	JOURNAL_TYPES,
	noNames,
	SITE_SETTING_FIELDS,
	TYPE_OF_ACTION,
	type JournalEntry,
	type JournalLine,
	type JournalNames,
} from '#lib/utils/journal.ts';

export const JOURNAL_PAGE = 200;
const ANONYMISED_EMAIL = 'anonymised@invalid';

export interface JournalFilters {
	/** An account's id, « stripe », « client », or nothing. */
	par: string;
	/** One of `JOURNAL_TYPES`, or nothing. */
	type: string;
}

/** What someone wrote by hand in the address filters nothing. */
export function journalFilters(params: URLSearchParams): JournalFilters {
	const par = params.get('par') ?? '';
	const type = params.get('type') ?? '';
	return {
		par: par === 'stripe' || par === 'client' || isUuid(par) ? par : '',
		type: JOURNAL_TYPES.some((known) => known.value === type) ? type : '',
	};
}

function condition({ par, type }: JournalFilters): SQL | undefined {
	const field = sql`coalesce(${auditLog.metadata}->>'field', '')`;
	const ofType = () => {
		const actions = Object.keys(TYPE_OF_ACTION).filter((action) => TYPE_OF_ACTION[action] === type);
		const settings = eq(auditLog.action, 'settings.update');
		if (type === 'site') return or(inArray(auditLog.action, actions), and(settings, inArray(field, SITE_SETTING_FIELDS)));
		if (type === 'parametres') return and(settings, sql`not ${inArray(field, SITE_SETTING_FIELDS)}`);
		return inArray(auditLog.action, actions);
	};
	const by = () => {
		if (par === 'stripe') return and(isNull(auditLog.adminId), sql`${auditLog.metadata}->>'by' = 'stripe'`);
		if (par === 'client') {
			return and(
				isNull(auditLog.adminId),
				sql`(${auditLog.metadata}->>'by' = 'guest' or ${auditLog.metadata}->>'cancelledBy' = 'guest')`
			);
		}
		return eq(auditLog.adminId, par);
	};
	return and(par ? by() : undefined, type ? ofType() : undefined);
}

/**
 * The next page starts after the last line shown, not after a number of lines: lines written
 * meanwhile shift nothing. The instant is kept to the microsecond, as the database has it.
 */
const CURSOR = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z)_(.+)$/;

function afterCursor(after: string | undefined): SQL | undefined {
	const [, at, id] = after?.match(CURSOR) ?? [];
	if (!at || !isUuid(id)) return undefined;
	return sql`(${auditLog.createdAt}, ${auditLog.id}) < (${at}::timestamptz, ${id}::uuid)`;
}

interface Account {
	firstName: string | null;
	lastName: string | null;
	email: string | null;
}

function accountName({ firstName, lastName, email }: Account): string {
	if (email?.endsWith(`@${FORMER_MEMBER_EMAIL_DOMAIN}`)) return 'Ancien membre de l’équipe';
	return [firstName, lastName].filter(Boolean).join(' ') || (email ?? '');
}

/** Old lines may hold anything where an id is expected: the database refuses those. */
const ids = (set: Set<string>) => [...set].filter(isUuid);

async function namesFor(lines: JournalLine[]): Promise<JournalNames> {
	const refs = journalRefs(lines);
	const names = noNames();
	const reservationIds = ids(refs.reservations);
	const seatingIds = ids(refs.seatings);
	const eventIds = ids(refs.events);
	const giftCardIds = ids(refs.giftCards);
	const roleIds = ids(refs.roles);
	const demandeIds = ids(refs.demandes);
	const userIds = ids(refs.users);
	const hashes = [...refs.clients];

	await Promise.all([
		(async () => {
			if (!reservationIds.length) return;
			const rows = await db
				.select({
					id: reservations.id,
					name: reservations.guestName,
					email: reservations.guestEmail,
					currency: reservations.currency,
					eventId: events.id,
					titleFr: events.titleFr,
					titleEn: events.titleEn,
					start: eventSessions.startTime,
					timeZone: events.timeZone,
				})
				.from(reservations)
				.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
				.innerJoin(events, eq(events.id, eventSessions.eventId))
				.where(inArray(reservations.id, reservationIds));
			for (const row of rows) {
				names.reservations.set(row.id, {
					name: row.name ?? '',
					erased: row.email === ANONYMISED_EMAIL,
					currency: row.currency,
					eventId: row.eventId,
					eventTitle: adminEventTitle(row),
					start: row.start.toISOString(),
					timeZone: row.timeZone,
				});
			}
		})(),
		(async () => {
			if (!seatingIds.length) return;
			const rows = await db
				.select({
					id: eventSessions.id,
					eventId: events.id,
					titleFr: events.titleFr,
					titleEn: events.titleEn,
					start: eventSessions.startTime,
					timeZone: events.timeZone,
				})
				.from(eventSessions)
				.innerJoin(events, eq(events.id, eventSessions.eventId))
				.where(inArray(eventSessions.id, seatingIds));
			for (const row of rows) {
				names.seatings.set(row.id, {
					eventId: row.eventId,
					eventTitle: adminEventTitle(row),
					start: row.start.toISOString(),
					timeZone: row.timeZone,
				});
			}
		})(),
		(async () => {
			if (!eventIds.length) return;
			const rows = await db
				.select({ id: events.id, titleFr: events.titleFr, titleEn: events.titleEn })
				.from(events)
				.where(inArray(events.id, eventIds));
			for (const row of rows) names.events.set(row.id, adminEventTitle(row));
		})(),
		(async () => {
			if (!giftCardIds.length) return;
			const rows = await db.select({ id: giftCards.id }).from(giftCards).where(inArray(giftCards.id, giftCardIds));
			for (const row of rows) names.giftCards.add(row.id);
		})(),
		(async () => {
			if (!roleIds.length) return;
			const rows = await db
				.select({ id: staffRoles.id, name: staffRoles.name })
				.from(staffRoles)
				.where(inArray(staffRoles.id, roleIds));
			for (const row of rows) names.roles.set(row.id, row.name);
		})(),
		(async () => {
			if (!userIds.length) return;
			const rows = await db
				.select({ id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email })
				.from(users)
				.where(inArray(users.id, userIds));
			for (const row of rows) names.users.set(row.id, accountName(row));
		})(),
		(async () => {
			if (!demandeIds.length) return;
			const rows = await db
				.select({ id: contactSubmissions.id, name: contactSubmissions.name })
				.from(contactSubmissions)
				.where(inArray(contactSubmissions.id, demandeIds));
			for (const row of rows) names.demandes.set(row.id, row.name);
		})(),
		(async () => {
			if (!hashes.length) return;
			// The Journal knows a Client by a hash of their address (guest-notes.ts).
			const email = sql<string>`lower(btrim(${reservations.guestEmail}))`;
			const hash = sql<string>`'sha256:' || substr(encode(sha256(convert_to(${email}, 'UTF8')), 'hex'), 1, 16)`;
			const rows = await db
				.select({
					hash,
					email,
					name: sql<string>`(array_agg(${reservations.guestName} order by ${reservations.createdAt} desc))[1]`,
				})
				.from(reservations)
				.where(and(isNotNull(reservations.guestEmail), sql`${email} <> ${ANONYMISED_EMAIL}`, inArray(hash, hashes)))
				.groupBy(email);
			for (const row of rows) {
				const key = guestKeyFromEmail(row.email);
				if (key) names.clients.set(row.hash, { key, name: row.name });
			}
		})(),
	]);
	return names;
}

export async function readJournal(
	filters: JournalFilters,
	after?: string
): Promise<{ entries: JournalEntry[]; next: string | null }> {
	const rows = await db
		.select({
			id: auditLog.id,
			action: auditLog.action,
			entityType: auditLog.entityType,
			entityId: auditLog.entityId,
			metadata: auditLog.metadata,
			createdAt: auditLog.createdAt,
			stamp: sql<string>`to_char(${auditLog.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
			adminId: auditLog.adminId,
			firstName: users.firstName,
			lastName: users.lastName,
			email: users.email,
		})
		.from(auditLog)
		.leftJoin(users, eq(users.id, auditLog.adminId))
		.where(and(condition(filters), afterCursor(after)))
		.orderBy(desc(auditLog.createdAt), desc(auditLog.id))
		// One more than shown says whether there is a next page.
		.limit(JOURNAL_PAGE + 1);

	const page = rows.slice(0, JOURNAL_PAGE);
	const lines = page.map((row: (typeof rows)[number]) => ({ ...row, at: row.createdAt.toISOString() }));
	const names = await namesFor(lines);
	const last = page.at(-1);
	return {
		entries: lines.map((line: (typeof lines)[number]) => ({
			id: line.id,
			at: line.at,
			by: line.adminId ? accountName(line) : actorWithoutAccount(line.metadata),
			sentence: journalSentence(line, names),
		})),
		next: last && rows.length > JOURNAL_PAGE ? `${last.stamp}_${last.id}` : null,
	};
}

export async function countJournal(filters: JournalFilters): Promise<number> {
	const [row] = await db
		.select({ count: sql<number>`count(*)::int` })
		.from(auditLog)
		.where(condition(filters));
	return row.count;
}

/** Those the filter « Par » offers: who has a line in the Journal, then the two without an account. */
export async function journalPeople(): Promise<{ value: string; label: string }[]> {
	const rows: ({ id: string } & Account)[] = await db
		.selectDistinct({ id: users.id, firstName: users.firstName, lastName: users.lastName, email: users.email })
		.from(auditLog)
		.innerJoin(users, eq(users.id, auditLog.adminId));
	return [
		...rows.map((row) => ({ value: row.id, label: accountName(row) })).sort((a, b) => a.label.localeCompare(b.label, 'fr')),
		{ value: 'stripe', label: 'Stripe' },
		{ value: 'client', label: 'Client' },
	];
}

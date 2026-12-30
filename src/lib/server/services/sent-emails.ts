/**
 * « Emails envoyés »: every email of the queue, whatever became of it. The list never reads a
 * body, which weighs 50 KB and opens a Ticket: one is read alone, when an Admin asks for it. Nor
 * does it give the page what the queue knows of an email, where the codes of gift cards are.
 */
import { and, count, desc, eq, gte, inArray, isNotNull, lt, not, or } from 'drizzle-orm';
import { isEmailState, type EmailKind, type EmailState, emailKindFr } from '#lib/utils/email-kinds.ts';
import { db } from '../db';
import { emailQueue, reservations } from '../db/schema';
import { emailMetadata } from '../email-metadata';
import { noteMayHaveLeft } from '../may-have-left';
import { recordAuditLogIn } from './audit-log';
import { failedEmails, SENDING_LASTS_MS, whyFr, type FailedEmail } from './failed-emails';
import { settleWaitlistEmail } from './waitlist-told';

/** The latest ones: the page says when there are more. */
export const EMAILS_SHOWN = 100;

export interface SentEmail {
	id: string;
	/** Its name in French. */
	name: string;
	recipient: string;
	subject: string;
	state: EmailState;
	/** Nobody knows whether it has arrived. */
	mayHaveLeft: boolean;
	tries: number;
	createdAt: string;
	lastAttemptAt: string | null;
	sentAt: string | null;
	/** Why it has not left, or not yet. */
	why: string | null;
	/** Its Reservation, while there is one. */
	reservation: string | null;
	/** What can still be done of one that did not leave: null when it is of no more use to anybody. */
	again: Omit<FailedEmail, 'failedAt' | 'reservationId' | 'waitlistEntryId'> | null;
}

const LISTED = {
	id: emailQueue.id,
	type: emailQueue.type,
	recipient: emailQueue.recipient,
	subject: emailQueue.subject,
	metadata: emailQueue.metadata,
	status: emailQueue.status,
	attempts: emailQueue.attempts,
	lastError: emailQueue.lastError,
	createdAt: emailQueue.createdAt,
	lastAttemptAt: emailQueue.lastAttemptAt,
	sentAt: emailQueue.sentAt,
};
type Listed = Pick<typeof emailQueue.$inferSelect, keyof typeof LISTED>;

/** An Admin is sending it at this moment. */
const beingSent = (now: Date) =>
	and(eq(emailQueue.status, 'sending'), isNotNull(emailQueue.lastAttemptAt), gte(emailQueue.lastAttemptAt, new Date(now.getTime() - SENDING_LASTS_MS)));

/** The state that a row shows: a sending that was cut is one of those that did not leave. */
function inState(state: EmailState, now: Date) {
	if (state === 'sending') return beingSent(now);
	if (state === 'failed') return or(eq(emailQueue.status, 'failed'), and(eq(emailQueue.status, 'sending'), not(beingSent(now)!)));
	return eq(emailQueue.status, state);
}

export async function sentEmails(filters: { state: EmailState | ''; kind: EmailKind | '' }, now = new Date()): Promise<{ emails: SentEmail[]; total: number }> {
	const chosen = and(
		filters.state ? inState(filters.state, now) : undefined,
		filters.kind ? eq(emailQueue.type, filters.kind) : undefined
	);
	const rows: Listed[] = await db.select(LISTED).from(emailQueue).where(chosen).orderBy(desc(emailQueue.createdAt)).limit(EMAILS_SHOWN);
	const [{ total }] = await db.select({ total: count() }).from(emailQueue).where(chosen);

	const given = new Map<string, FailedEmail>();
	if (rows.some(({ status }) => status === 'failed' || status === 'sending')) {
		for (const email of await failedEmails({ now })) given.set(email.id, email);
	}
	const reservationOf = (row: Listed) => {
		const { reservationId } = emailMetadata(row.metadata);
		return typeof reservationId === 'string' ? reservationId : null;
	};
	const ids = [...new Set(rows.map(reservationOf).filter((id) => id !== null))];
	const kept: { id: string }[] = ids.length
		? await db.select({ id: reservations.id }).from(reservations).where(inArray(reservations.id, ids))
		: [];
	const there = new Set(kept.map(({ id }) => id));

	const emails = rows.map((row): SentEmail => {
		const cut = row.status === 'sending' && (!row.lastAttemptAt || row.lastAttemptAt.getTime() < now.getTime() - SENDING_LASTS_MS);
		// One of a state that this version does not know is shown as closed: nothing is offered for it.
		const state = cut ? 'failed' : isEmailState(row.status) ? row.status : 'settled';
		const waits = state === 'pending' && row.attempts > 0;
		const reservationId = reservationOf(row);
		const failed = given.get(row.id);
		let again: SentEmail['again'] = null;
		if (failed) {
			const { failedAt: _at, reservationId: _reservation, waitlistEntryId: _entry, ...rest } = failed;
			again = rest;
		}
		return {
			id: row.id,
			name: emailKindFr(row.type),
			recipient: row.recipient,
			subject: row.subject,
			state,
			mayHaveLeft: state === 'failed' && (failed?.mayHaveLeft ?? (cut || noteMayHaveLeft(row.lastError))),
			tries: triesOf(row),
			createdAt: row.createdAt.toISOString(),
			lastAttemptAt: row.lastAttemptAt?.toISOString() ?? null,
			sentAt: row.sentAt?.toISOString() ?? null,
			why: state === 'failed' ? (failed?.why ?? (cut ? null : whyFr(row.lastError))) : waits ? whyFr(row.lastError) : null,
			reservation: reservationId && there.has(reservationId) ? `/admin/reservations/${reservationId}` : null,
			again,
		};
	});
	return { emails, total };
}

/**
 * The queue counts the tries that failed, and leaves the last error on an email that it sends in
 * the end. An Admin's sending is counted before it leaves, and takes the error away.
 */
const triesOf = ({ status, attempts, lastError }: Listed) =>
	status === 'sent' && (attempts === 0 || lastError !== null) ? attempts + 1 : attempts;

/** The whole email, as it was written. */
export async function emailBody(id: string): Promise<{ html: string; text: string } | null> {
	const [email] = await db.select({ html: emailQueue.htmlBody, text: emailQueue.textBody }).from(emailQueue).where(eq(emailQueue.id, id));
	return email ?? null;
}

export async function deleteEmail({ id, actorId }: { id: string; actorId: string }): Promise<{ ok: true } | { ok: false; error: string }> {
	const deleted: Listed | undefined = await db.transaction(async (tx: typeof db) => {
		// What is being sent is noted on its row, and may have to be sent again.
		const [email] = await tx.delete(emailQueue).where(and(eq(emailQueue.id, id), not(beingSent(new Date())!))).returning(LISTED);
		if (email) {
			await recordAuditLogIn(tx, {
				adminId: actorId,
				action: 'email.deleted',
				entityType: 'email',
				entityId: id,
				metadata: { kind: email.type },
			});
		}
		return email;
	});
	if (!deleted) {
		const [there] = await db.select({ id: emailQueue.id }).from(emailQueue).where(eq(emailQueue.id, id));
		return { ok: false, error: there ? 'Cet email est en cours d’envoi. Réessayez dans deux minutes.' : 'Cet email a déjà été supprimé.' };
	}
	// It would have told someone of the Waitlist: they wait again, unless a try may have reached them.
	if (deleted.status === 'pending') {
		await settleWaitlistEmail(deleted.metadata, deleted.lastError && noteMayHaveLeft(deleted.lastError) ? 'unknown' : 'refused');
	}
	return { ok: true };
}

/** The emails sent more than 30 days ago. Says how many. */
export async function deleteOldEmails(now = new Date()): Promise<number> {
	const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
	const gone = await db
		.delete(emailQueue)
		.where(and(eq(emailQueue.status, 'sent'), lt(emailQueue.sentAt, monthAgo)))
		.returning({ id: emailQueue.id });
	return gone.length;
}

/**
 * What an Admin does about an email that did not leave: send it again, to the address shown or to
 * a corrected one, or close it.
 *
 * - It leaves once. Whoever sends it takes the row first, by the version their page showed: a
 *   second click and a second Admin find another version, and send nothing.
 * - It goes to the address that the page showed. When that has changed since, nothing leaves.
 * - Without an answer from Brevo it stays in the list, as « peut-être arrivé »: an Admin decides.
 *   Not for the Waitlist, where the same person is never told twice (`waitlist-told.ts`).
 * - A link to a password is never sent from here, nor a gift card to another address than its own.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';
import { emailKindFr } from '#lib/utils/email-kinds.ts';
import { normaliseEmail } from '#lib/utils/guest-email.ts';
import { nameOf } from '#lib/utils/person-name.ts';
import { REFUSAL_FR } from '#lib/utils/waitlist-line.ts';
import { db } from '../db';
import { emailQueue, reservations, waitlist } from '../db/schema';
import { emailMetadata } from '../email-metadata';
import { isBrevoConfigured } from '../env';
import { sendKeptEmail } from '../jobs/process-email-queue';
import { mayHaveLeft, noteMayHaveLeft } from '../may-have-left';
import { recordAuditLog } from './audit-log';
import { failedEmails, whyFr, type FailedEmail } from './failed-emails';

export type EmailOutcome =
	| { ok: true; message: string }
	/** `field`: said under the address. `unknown`: it may have left. */
	| { ok: false; error: string; field?: 'address'; unknown?: boolean };

const no = (error: string): EmailOutcome => ({ ok: false, error });
const refusedAddress = (error: string): EmailOutcome => ({ ok: false, error, field: 'address' });
const GONE = 'Cet email n’est plus à traiter : il est parti, quelqu’un s’en est occupé, ou il ne sert plus. Rien n’a été envoyé.';

type Kept = typeof emailQueue.$inferSelect;

/** Takes the email for this Admin alone; undefined when somebody else has. */
async function take({ id, version }: FailedEmail): Promise<Kept | undefined> {
	const [taken] = await db
		.update(emailQueue)
		.set({ status: 'sending', attempts: version + 1, lastAttemptAt: new Date() })
		.where(and(eq(emailQueue.id, id), eq(emailQueue.attempts, version), inArray(emailQueue.status, ['failed', 'sending'])))
		.returning();
	return taken;
}

/** Nothing was handed over: the email is again as it was, for the same page. */
async function giveBack({ id, version, failedAt, mayHaveLeft: unknown }: FailedEmail, lastError: string | null) {
	await db
		.update(emailQueue)
		.set({
			status: 'failed',
			attempts: version,
			lastAttemptAt: failedAt,
			// A sending that was cut stays one that nobody knows the end of.
			lastError: unknown && !noteMayHaveLeft(lastError) ? 'Interrupted' : lastError,
		})
		.where(and(eq(emailQueue.id, id), eq(emailQueue.attempts, version + 1)));
}

export async function sendFailedEmail(input: {
	id: string;
	version: number;
	/** The address that the Admin's page showed. */
	shown: string;
	/** « Corriger l’adresse et renvoyer ». */
	corrected?: { address: string; onReservation: boolean };
	actorId: string;
}): Promise<EmailOutcome> {
	const { corrected, actorId } = input;
	const [email] = await failedEmails({ only: input.id });
	if (!email || email.version !== input.version) return no(GONE);

	let to = email.to;
	if (corrected) {
		if (!email.correction) return no(email.blocked ?? 'L’adresse de cet email ne se corrige pas ici.');
		to = normaliseEmail(corrected.address);
		const { isEmailAddress } = await import('./team-accounts');
		if (!to || to.length > 255 || !isEmailAddress(to)) return refusedAddress('Cette adresse n’est pas valide. Exemple : alice@exemple.fr');
	} else {
		if (email.blocked) return no(`${email.blocked.replace(/\.$/, '')}. Rien n’a été envoyé.`);
		if (!to || normaliseEmail(to) !== normaliseEmail(input.shown)) {
			return no(`L’adresse a changé entre-temps${to ? ` : ${to}` : ''}. Rien n’a été envoyé.`);
		}
	}
	if (!isBrevoConfigured()) return no('L’envoi d’emails n’est pas configuré. Rien n’a été envoyé.');

	const taken = await take(email);
	if (!taken) return no(GONE);

	try {
		const refusal = corrected && (await writeAddress(email, to!, corrected.onReservation, actorId));
		if (refusal) {
			await giveBack(email, taken.lastError);
			return refusal;
		}
	} catch (err) {
		// The code only: a query that fails holds the address.
		logger.error({ emailId: email.id, code: codeOf(err) }, '[Failed emails] Correcting an address failed');
		await giveBack(email, taken.lastError);
		return no('L’adresse n’a pas pu être corrigée. Rien n’a été envoyé.');
	}

	const outcome = email.waitlistEntryId ? await tellAgain(email, taken) : await send(taken, to!, corrected && !corrected.onReservation);
	if (outcome.ok) {
		await recordAuditLog({
			adminId: actorId,
			action: 'email.sent_again',
			entityType: 'email',
			entityId: email.id,
			// Never the address.
			metadata: { kind: email.kind, ...(email.reservationId ? { reservationId: email.reservationId } : {}), corrected: !!corrected },
		});
	}
	return outcome;
}

const codeOf = (error: unknown) => (error as { cause?: { code?: string } } | null)?.cause?.code;

/** Where a corrected address is kept, besides the email itself. Says why not when it is refused. */
async function writeAddress(email: FailedEmail, to: string, onReservation: boolean, actorId: string): Promise<EmailOutcome | null> {
	if (email.correction === 'waitlist') {
		return db.transaction(async (tx: typeof db) => {
			const [entry] = await tx.select().from(waitlist).where(eq(waitlist.id, email.waitlistEntryId!)).for('update');
			if (!entry || entry.notified) return no(GONE);
			// Twice in the same line, they would be told twice.
			const [twin] = await tx
				.select({ id: waitlist.id })
				.from(waitlist)
				.where(and(eq(waitlist.eventSessionId, entry.eventSessionId), sql`lower(${waitlist.email}) = ${to}`, sql`${waitlist.id} <> ${entry.id}`));
			if (twin) return refusedAddress('Cette adresse attend déjà pour ce repas.');
			await tx.update(waitlist).set({ email: to }).where(eq(waitlist.id, entry.id));
			return null;
		});
	}
	if (email.correction !== 'reservation' || !onReservation) return null;

	const [row] = await db.select().from(reservations).where(eq(reservations.id, email.reservationId!));
	if (!row) return no('La réservation n’existe plus. Rien n’a été envoyé.');
	const shown = {
		...nameOf({ firstName: row.guestFirstName, lastName: row.guestLastName, fullName: row.guestName }),
		email: row.guestEmail ?? '',
		phone: row.guestPhone ?? '',
		dietary: row.dietaryRequirements ?? '',
	};
	const { correctGuestDetails } = await import('./guest-details');
	const result = await correctGuestDetails({
		reservationId: row.id,
		actorId,
		shown,
		typed: { ...shown, email: to },
		// Nothing about the allergies changes: the consent they were given with stands.
		consent: true,
	});
	if (result.ok) return null;
	return result.field === 'email' ? refusedAddress(result.error) : no(`${result.error} Rien n’a été envoyé.`);
}

/** The same email, as it was written. */
async function send(email: Kept, to: string, chosen: boolean | undefined): Promise<EmailOutcome> {
	const note = (values: Partial<typeof emailQueue.$inferInsert>) =>
		db
			.update(emailQueue)
			.set({
				recipient: to,
				// Whether this email keeps the address typed for it, or follows that of the Reservation.
				...(chosen === undefined ? {} : { metadata: JSON.stringify({ ...emailMetadata(email.metadata), addressChosen: chosen }) }),
				...values,
			})
			// Only while it is still this sending: a very slow one may have been taken over.
			.where(and(eq(emailQueue.id, email.id), eq(emailQueue.attempts, email.attempts)));

	try {
		await sendKeptEmail({ ...email, recipient: to });
	} catch (error) {
		const lastError = error instanceof Error ? error.message : 'Unknown error';
		logger.error({ emailId: email.id, type: email.type, error: lastError }, '[Failed emails] An email sent again did not leave');
		await noted(email.id, note({ status: 'failed', lastError }));
		return mayHaveLeft(error)
			? { ok: false, unknown: true, error: `Le service d’envoi n’a pas répondu : l’email est peut-être parti à ${to}. Il reste dans la liste.` }
			: no(`L’email n’est pas parti à ${to}. ${whyFr(lastError)}`);
	}
	await noted(email.id, note({ status: 'sent', sentAt: new Date(), lastError: null }));
	return { ok: true, message: `${emailKindFr(email.type)} : email envoyé à ${to}` };
}

/** What Brevo answered stands, whether it can be noted or not: the row then says that nobody knows. */
async function noted(emailId: string, writing: Promise<unknown>) {
	try {
		await writing;
	} catch (err) {
		logger.error({ emailId, code: codeOf(err) }, '[Failed emails] What became of an email could not be noted');
	}
}

/**
 * Someone of the Waitlist: told as from the Waitlist itself, which takes the person first and
 * writes what is true now, places and hours, in an email of its own. This one is over.
 */
async function tellAgain(email: FailedEmail, taken: Kept): Promise<EmailOutcome> {
	const { tellOne } = await import('./waitlist');
	let telling: Awaited<ReturnType<typeof tellOne>>;
	try {
		telling = await tellOne(email.waitlistEntryId!);
	} catch (err) {
		logger.error({ emailId: email.id, code: codeOf(err) }, '[Failed emails] Telling someone of the waitlist failed');
		await giveBack(email, taken.lastError);
		return no('Le message n’a pas pu être envoyé. Ouvrez la liste d’attente pour voir où en est cette personne.');
	}
	if (telling.refusal) {
		await giveBack(email, taken.lastError);
		if (telling.refusal === 'gone') return no('Cette personne n’attend plus : elle a été prévenue ou retirée entre-temps. Rien n’a été envoyé.');
		if (telling.refusal === 'no-room') return no('Il n’y a plus assez de places libres pour cette personne. Rien n’a été envoyé.');
		return no(REFUSAL_FR[telling.refusal]);
	}
	await noted(email.id, db.update(emailQueue).set({ status: 'settled' }).where(eq(emailQueue.id, email.id)));
	if (telling.told.length > 0) return { ok: true, message: '1 personne prévenue' };
	return telling.unknown.length > 0
		? { ok: false, unknown: true, error: 'Le service d’envoi n’a pas répondu : cette personne est peut-être prévenue. Appelez-la.' }
		: no('Le message n’est pas parti : cette personne attend toujours.');
}

/** « C’est réglé »: it leaves the list without being sent, for good. */
export async function settleFailedEmail({ id, version, actorId }: { id: string; version: number; actorId: string }): Promise<EmailOutcome> {
	const [email] = await failedEmails({ only: id });
	const [settled] =
		email?.version === version
			? await db
					.update(emailQueue)
					.set({ status: 'settled' })
					.where(and(eq(emailQueue.id, id), eq(emailQueue.attempts, version), inArray(emailQueue.status, ['failed', 'sending'])))
					.returning({ id: emailQueue.id })
			: [];
	if (!settled) return no('Cet email n’est plus dans la liste : il est parti, ou quelqu’un vient de s’en occuper.');
	await recordAuditLog({
		adminId: actorId,
		action: 'email.settled',
		entityType: 'email',
		entityId: id,
		metadata: { kind: email.kind, ...(email.reservationId ? { reservationId: email.reservationId } : {}) },
	});
	return { ok: true, message: 'L’email a quitté la liste.' };
}

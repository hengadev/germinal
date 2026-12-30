/**
 * Issue 055 — Erase a Guest's data, an RGPD erasure request answered by an
 * Admin from the Guest's « Clients » page. Everything happens in one
 * transaction: every Reservation with that normalised email is anonymised
 * with the same values as the retention purge (issue 052's job), the
 * Dietary Requirements and their consent are cleared, and the notes-and-
 * tags row, the subscriber row and the waitlist entries are deleted.
 * Amounts, dates, statuses and Stripe ids stay for accounting.
 */
import { and, eq, gt, inArray, ne, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	auditLog,
	emailQueue,
	eventSessions,
	giftCards,
	guestNotes,
	reservations,
	subscribers,
	waitlist
} from '../db/schema';
import { ANONYMISED_EMAIL, ANONYMISED_NAME } from '../jobs/purge-personal-data';

export interface EraseGuestResult {
	ok: boolean;
	error?: string;
	/** Counts for the audit entry: never the email. */
	counts?: {
		reservationsAnonymised: number;
		notesDeleted: number;
		subscribersDeleted: number;
		waitlistDeleted: number;
		giftCardsEmptied: number;
		emailsDeleted: number;
	};
}

/**
 * Lines of the Journal written before hold a name: an invitation beside its Reservation, a
 * party removed at the door only by itself, since its Reservation is deleted. That one has
 * no address to be found by, so it goes by the name: better one name too many than one left.
 */
async function forgetNamesInJournal(tx: typeof db, theirs: { id: string; guestName: string | null }[]) {
	if (theirs.length === 0) return;
	await tx
		.update(auditLog)
		.set({ metadata: sql`${auditLog.metadata} - 'name'` })
		.where(
			and(
				eq(auditLog.action, 'reservation.invite'),
				inArray(
					auditLog.entityId,
					theirs.map((reservation) => reservation.id)
				)
			)
		);
	const names = theirs.flatMap(({ guestName }) =>
		guestName && guestName !== ANONYMISED_NAME ? [guestName.trim().toLowerCase()] : []
	);
	if (names.length === 0) return;
	await tx
		.update(auditLog)
		.set({ metadata: sql`jsonb_set(${auditLog.metadata}, '{guestName}', to_jsonb(${ANONYMISED_NAME}::text))` })
		.where(
			and(
				eq(auditLog.action, 'reservation.remove'),
				inArray(sql`lower(btrim(${auditLog.metadata}->>'guestName'))`, names)
			)
		);
}

/**
 * Refused while the email has a confirmed Reservation on a Seating that
 * hasn't ended: the Restaurant still needs the Guest's identity to seat
 * them (and find them a no-show).
 */
export async function eraseGuest(rawEmail: string, now: Date = new Date()): Promise<EraseGuestResult> {
	const email = rawEmail.trim().toLowerCase();

	return db.transaction(async (tx: typeof db) => {
		const [upcoming] = await tx
			.select({ id: reservations.id })
			.from(reservations)
			.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
			.where(
				and(
					eq(reservations.status, 'confirmed'),
					gt(eventSessions.endTime, now),
					sql`lower(btrim(${reservations.guestEmail})) = ${email}`
				)
			)
			.limit(1);
		if (upcoming) {
			return {
				ok: false,
				error:
					'Impossible : ce client a une réservation confirmée sur une séance à venir. ' +
					'Attendez la fin de la séance avant d\u2019effacer ses données.'
			};
		}

		const matchEmail = sql`lower(btrim(${reservations.guestEmail})) = ${email}`;

		// Read before they are emptied: the Journal's older lines hold them.
		const theirs: { id: string; guestName: string | null }[] = await tx
			.select({ id: reservations.id, guestName: reservations.guestName })
			.from(reservations)
			.where(matchEmail);
		await forgetNamesInJournal(tx, theirs);

		const anonymised = await tx
			.update(reservations)
			.set({
				guestEmail: ANONYMISED_EMAIL,
				guestName: ANONYMISED_NAME,
				guestFirstName: null,
				guestLastName: null,
				guestPhone: null,
				ipAddress: null,
				userAgent: null,
				dietaryRequirements: null,
				dietaryConsentAt: null,
				updatedAt: now
			})
			.where(matchEmail)
			.returning({ id: reservations.id });

		const notes = await tx.delete(guestNotes).where(eq(guestNotes.email, email)).returning({
			email: guestNotes.email
		});

		const subs = await tx.delete(subscribers).where(eq(subscribers.email, email)).returning({
			id: subscribers.id
		});

		const entries = await tx
			.delete(waitlist)
			.where(sql`lower(btrim(${waitlist.email})) = ${email}`)
			.returning({ id: waitlist.id });

		// A card keeps its code, amounts, dates and Stripe reference, so it still works; the
		// names, the email and the message of the person who gave or received it go.
		const bought = await tx
			.update(giftCards)
			.set({ buyerFirstName: null, buyerLastName: null, buyerName: null, buyerEmail: null, message: null, updatedAt: now })
			.where(sql`lower(btrim(${giftCards.buyerEmail})) = ${email}`)
			.returning({ id: giftCards.id });
		const received = await tx
			.update(giftCards)
			.set({
				recipientFirstName: null,
				recipientLastName: null,
				recipientName: null,
				recipientEmail: null,
				message: null,
				updatedAt: now
			})
			.where(sql`lower(btrim(${giftCards.recipientEmail})) = ${email}`)
			.returning({ id: giftCards.id });

		// Whatever is still to leave stays: the Ticket or the notice on its way to this address.
		const mails = await tx
			.delete(emailQueue)
			.where(and(sql`lower(btrim(${emailQueue.recipient})) = ${email}`, ne(emailQueue.status, 'pending')))
			.returning({ id: emailQueue.id });

		return {
			ok: true,
			counts: {
				reservationsAnonymised: anonymised.length,
				notesDeleted: notes.length,
				subscribersDeleted: subs.length,
				waitlistDeleted: entries.length,
				giftCardsEmptied: new Set([...bought, ...received].map((card) => card.id)).size,
				emailsDeleted: mails.length
			}
		};
	});
}

import { db } from '../db';
import {
	auditLog,
	contactSubmissions,
	emailQueue,
	eventSessions,
	giftCards,
	guestNotes,
	reservations,
	sessions,
	subscribers,
	users,
	waitlist,
} from '../db/schema';
import { and, eq, inArray, isNotNull, lt, ne, notLike, or, sql, isNull } from 'drizzle-orm';
import { jobLogger } from '../logger';
import { DIETARY_REQUIREMENTS_RETENTION_DAYS } from '#lib/utils/dietary-requirements.ts';

/**
 * GDPR retention: personal data is kept only as long as the privacy page
 * (legal/privacy, "Durées de conservation") says. Amounts, dates, statuses and
 * Stripe IDs stay, so revenue figures and the payment trail survive; the
 * accounting archive itself is the e-invoicing platform's job, not the app's.
 *
 * Time-based and idempotent: after a backup restore, the next run (or one by
 * hand) removes again whatever the restore brought back.
 */
export const RETENTION = {
	/** Guest identity on a reservation, counted from the session's end. */
	reservationAfterSessionDays: 365,
	/** A reservation that was never paid (status expired), from its expiry. */
	abandonedReservationDays: 30,
	/** IP address and user agent (fraud prevention), from creation. */
	technicalDataDays: 365,
	/** Dietary Requirements and their consent (health data, issue 041),
	 * from the session's start. */
	dietaryRequirementsAfterSessionStartDays: DIETARY_REQUIREMENTS_RETENTION_DAYS,
	/** Waitlist entries, from the session's end. */
	waitlistAfterSessionDays: 30,
	/** Contact form messages, from receipt. */
	contactSubmissionDays: 365,
	/** Sent or failed emails (they hold names and ticket links), from creation. */
	emailQueueDays: 30,
	/** A deactivated admin or staff account, from its deactivation. */
	deactivatedTeamAccountDays: 365,
	/** Admin action log (who did what), from the action. */
	auditLogDays: 3 * 365,
	/** An unsubscribed newsletter address (issue 052), from the unsubscribe. */
	unsubscribedSubscriberDays: 30,
	/** A form signup that was never confirmed (double opt-in, issue 053),
	 * from the last confirmation email sent. */
	unconfirmedFormSubscriberDays: 30,
	/** A gift card's buyer and recipient names, emails and message (issue 072), from its expiry. */
	giftCardAfterExpiryDays: 365,
} as const;

/** Replaces the guest's email; the column is NOT NULL. */
export const ANONYMISED_EMAIL = 'anonymised@invalid';
export const ANONYMISED_NAME = 'Anonymised';
/** Team accounts keep their row (tasks and assignments point at it). */
export const FORMER_MEMBER_EMAIL_DOMAIN = 'former-member.invalid';

export interface PurgePersonalDataResult {
	reservationsAnonymised: number;
	technicalDataCleared: number;
	dietaryRequirementsErased: number;
	waitlistDeleted: number;
	contactSubmissionsDeleted: number;
	emailsDeleted: number;
	teamAccountsAnonymised: number;
	auditLogDeleted: number;
	/** Guest notes and tags (issue 050) left without an identity. */
	guestNotesDeleted: number;
	/** Unsubscribed newsletter addresses (issue 052). */
	subscribersDeleted: number;
	/** Gift cards whose buyer or recipient details were emptied (issue 072). */
	giftCardsEmptied: number;
}

function daysAgo(days: number, now: Date): Date {
	return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

export async function purgePersonalData(now: Date = new Date()): Promise<PurgePersonalDataResult> {
	const endedSessions = (days: number) =>
		db
			.select({ id: eventSessions.id })
			.from(eventSessions)
			.where(lt(eventSessions.endTime, daysAgo(days, now)));

	const anonymised = await db
		.update(reservations)
		.set({
			guestEmail: ANONYMISED_EMAIL,
			guestName: ANONYMISED_NAME,
			guestFirstName: null,
			guestLastName: null,
			guestPhone: null,
			ipAddress: null,
			userAgent: null,
			updatedAt: now,
		})
		.where(
			and(
				// A Walk-in may have no email (issue 020): NULL <> x is never true
				// in SQL, so without isNull those parties would never be purged.
				or(isNull(reservations.guestEmail), ne(reservations.guestEmail, ANONYMISED_EMAIL)),
				or(
					inArray(reservations.eventSessionId, endedSessions(RETENTION.reservationAfterSessionDays)),
					and(
						eq(reservations.status, 'expired'),
						lt(reservations.expiresAt, daysAgo(RETENTION.abandonedReservationDays, now))
					)
				)
			)
		)
		.returning({ id: reservations.id });

	// Anonymised while only the full name was emptied: the first and last names stayed behind.
	await db
		.update(reservations)
		.set({ guestFirstName: null, guestLastName: null, updatedAt: now })
		.where(
			and(
				eq(reservations.guestEmail, ANONYMISED_EMAIL),
				or(isNotNull(reservations.guestFirstName), isNotNull(reservations.guestLastName))
			)
		);

	// A party added at the door by mistake is deleted (services/spot-parties.ts), and its name
	// stays in the Journal: it goes when it would have gone from the Reservation.
	const removed = await db
		.update(auditLog)
		.set({ metadata: sql`jsonb_set(${auditLog.metadata}, '{guestName}', to_jsonb(${ANONYMISED_NAME}::text))` })
		.where(
			and(
				eq(auditLog.action, 'reservation.remove'),
				lt(auditLog.createdAt, daysAgo(RETENTION.reservationAfterSessionDays, now)),
				sql`${auditLog.metadata}->>'guestName' <> ${ANONYMISED_NAME}`
			)
		)
		.returning({ id: auditLog.id });

	// An invitation's older lines hold the name of its guest: it goes with the Reservation's,
	// or, the Reservation being gone, at the age a Reservation's name goes.
	await db
		.update(auditLog)
		.set({ metadata: sql`${auditLog.metadata} - 'name'` })
		.where(
			and(
				eq(auditLog.action, 'reservation.invite'),
				sql`${auditLog.metadata}->>'name' is not null`,
				or(
					sql`exists (select 1 from ${reservations} where ${reservations.id}::text = ${auditLog.entityId} and ${reservations.guestEmail} = ${ANONYMISED_EMAIL})`,
					and(
						lt(auditLog.createdAt, daysAgo(RETENTION.reservationAfterSessionDays, now)),
						sql`not exists (select 1 from ${reservations} where ${reservations.id}::text = ${auditLog.entityId})`
					)
				)
			)
		);

	const technical = await db
		.update(reservations)
		.set({ ipAddress: null, userAgent: null })
		.where(
			and(
				lt(reservations.createdAt, daysAgo(RETENTION.technicalDataDays, now)),
				or(isNotNull(reservations.ipAddress), isNotNull(reservations.userAgent))
			)
		)
		.returning({ id: reservations.id });

	// Dietary Requirements are health data (issue 041): the answer and its
	// consent instant go 30 days after the Seating starts, whatever else the
	// Reservation keeps.
	const dietary = await db
		.update(reservations)
		.set({ dietaryRequirements: null, dietaryConsentAt: null, updatedAt: now })
		.where(
			and(
				or(isNotNull(reservations.dietaryRequirements), isNotNull(reservations.dietaryConsentAt)),
				inArray(
					reservations.eventSessionId,
					db
						.select({ id: eventSessions.id })
						.from(eventSessions)
						.where(lt(eventSessions.startTime, daysAgo(RETENTION.dietaryRequirementsAfterSessionStartDays, now)))
				)
			)
		)
		.returning({ id: reservations.id });

	const waitlistRows = await db
		.delete(waitlist)
		.where(inArray(waitlist.eventSessionId, endedSessions(RETENTION.waitlistAfterSessionDays)))
		.returning({ id: waitlist.id });

	const contacts = await db
		.delete(contactSubmissions)
		.where(lt(contactSubmissions.createdAt, daysAgo(RETENTION.contactSubmissionDays, now)))
		.returning({ id: contactSubmissions.id });

	const emails = await db
		.delete(emailQueue)
		.where(
			and(
				// Whatever is not about to leave: sent, failed, settled by an Admin, cut while it was sent.
				ne(emailQueue.status, 'pending'),
				lt(emailQueue.createdAt, daysAgo(RETENTION.emailQueueDays, now))
			)
		)
		.returning({ id: emailQueue.id });

	// A deactivated account has role 'user' (there are no customer accounts).
	// Accounts deactivated before deactivated_at existed count from their
	// last update.
	const teamAccounts = await db
		.update(users)
		.set({
			email: sql`'former-' || ${users.id} || '@' || ${FORMER_MEMBER_EMAIL_DOMAIN}`,
			firstName: 'Former',
			lastName: 'team member',
			phone: null,
			passwordHash: '!',
			passwordResetToken: null,
			passwordResetExpires: null,
			updatedAt: now,
		})
		.where(
			and(
				eq(users.role, 'user'),
				notLike(users.email, `%@${FORMER_MEMBER_EMAIL_DOMAIN}`),
				sql`coalesce(${users.deactivatedAt}, ${users.updatedAt}) < ${daysAgo(RETENTION.deactivatedTeamAccountDays, now).toISOString()}`
			)
		)
		.returning({ id: users.id });
	if (teamAccounts.length > 0) {
		await db.delete(sessions).where(
			inArray(
				sessions.userId,
				teamAccounts.map((u: { id: string }) => u.id)
			)
		);
	}

	const audit = await db
		.delete(auditLog)
		.where(lt(auditLog.createdAt, daysAgo(RETENTION.auditLogDays, now)))
		.returning({ id: auditLog.id });

	// Newsletter (issue 052): an unsubscribed address goes 30 days after
	// the unsubscribe — the privacy page says so.
	const unsubscribed = await db
		.delete(subscribers)
		.where(
			and(
				isNotNull(subscribers.unsubscribedAt),
				lt(subscribers.unsubscribedAt, daysAgo(RETENTION.unsubscribedSubscriberDays, now))
			)
		)
		.returning({ id: subscribers.id });

	// Newsletter (issue 053): a form signup never confirmed by its link —
	// double opt-in — goes 30 days after the last confirmation email.
	const unconfirmed = await db
		.delete(subscribers)
		.where(
			and(
				isNull(subscribers.confirmedAt),
				eq(subscribers.source, 'form'),
				lt(subscribers.updatedAt, daysAgo(RETENTION.unconfirmedFormSubscriberDays, now))
			)
		)
		.returning({ id: subscribers.id });

	// Guest notes and tags (issue 050) are personal data: they go once no
	// non-anonymised Reservation with that email remains. Runs last, after
	// the anonymisation above, so a just-purged identity takes its notes
	// with it in the same run.
	const notes = await db
		.delete(guestNotes)
		.where(
			sql`not exists (
				select 1 from ${reservations} r
				where lower(btrim(r.guest_email)) = ${guestNotes.email}
					and r.guest_email is not null
					and r.guest_email <> '' 
					and r.guest_email <> ${ANONYMISED_EMAIL}
			)`
		)
		.returning({ email: guestNotes.email });

	// Gift cards (issue 072): a year after expiry the people's names, emails and message go;
	// the code, amounts, dates and Stripe reference stay, as the card is kept for accounting.
	const giftCardPersonal = [
		giftCards.buyerFirstName,
		giftCards.buyerLastName,
		giftCards.buyerName,
		giftCards.buyerEmail,
		giftCards.recipientFirstName,
		giftCards.recipientLastName,
		giftCards.recipientName,
		giftCards.recipientEmail,
		giftCards.message,
	];
	const cards = await db
		.update(giftCards)
		.set({
			buyerFirstName: null,
			buyerLastName: null,
			buyerName: null,
			buyerEmail: null,
			recipientFirstName: null,
			recipientLastName: null,
			recipientName: null,
			recipientEmail: null,
			message: null,
			updatedAt: now,
		})
		.where(
			and(
				lt(giftCards.expiresAt, daysAgo(RETENTION.giftCardAfterExpiryDays, now)),
				or(...giftCardPersonal.map((column) => isNotNull(column)))
			)
		)
		.returning({ id: giftCards.id });

	const result = {
		reservationsAnonymised: anonymised.length + removed.length,
		technicalDataCleared: technical.length,
		dietaryRequirementsErased: dietary.length,
		waitlistDeleted: waitlistRows.length,
		contactSubmissionsDeleted: contacts.length,
		emailsDeleted: emails.length,
		teamAccountsAnonymised: teamAccounts.length,
		auditLogDeleted: audit.length,
		guestNotesDeleted: notes.length,
		subscribersDeleted: unsubscribed.length + unconfirmed.length,
		giftCardsEmptied: cards.length,
	};
	jobLogger.info(result, '[Purge Job] Personal data retention applied');
	return result;
}

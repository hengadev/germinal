import { and, eq, gt, gte, inArray, isNull, lte, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../db';
import { events, eventSessions, reservations, waitlist } from '../db/schema';
import { queueEmail } from '../jobs/process-email-queue';
import { endedEmail } from './waitlist-message';
import { seatingsWaitedFor } from './waitlist';

/** How far back a request that ran out is still told: an hourly job, with a day to spare. */
const TELL_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Tell the guests whose 7-day request ended without a place. Only entries that ran
 * out within the last day, still waiting, not yet told, and whose Seating's bookings are still
 * open: one that ended because its bookings closed gets nothing. Nor does someone who has booked
 * since, or asked again. The email and the stamp
 * `ended_told_at` commit together, so nobody is told twice, even when the job runs twice.
 */
export async function tellEndedWaitlistEntries(now: Date = new Date()): Promise<{ told: number }> {
	const again = alias(waitlist, 'again');
	const sameEmail = (column: typeof reservations.guestEmail | typeof again.email) => sql`lower(btrim(${column})) = lower(btrim(${waitlist.email}))`;

	return db.transaction(async (tx) => {
		const ended = await tx
			.select({
				id: waitlist.id,
				seatingId: waitlist.eventSessionId,
				email: waitlist.email,
				startTime: eventSessions.startTime,
				eventId: events.id,
				timeZone: events.timeZone,
				titleEn: events.titleEn,
				titleFr: events.titleFr,
			})
			.from(waitlist)
			.innerJoin(eventSessions, eq(eventSessions.id, waitlist.eventSessionId))
			.innerJoin(events, eq(events.id, eventSessions.eventId))
			.where(and(
				eq(waitlist.notified, false),
				isNull(waitlist.endedToldAt),
				lte(waitlist.expiresAt, now),
				gte(waitlist.expiresAt, new Date(now.getTime() - TELL_WINDOW_MS)),
				gt(eventSessions.startTime, now),
				sql`${eventSessions.startTime} - make_interval(hours => coalesce(${events.bookingClosesHoursBefore}, 0)) > ${now.toISOString()}::timestamptz`,
				notExists(
					tx.select({ id: reservations.id }).from(reservations).where(and(
						eq(reservations.eventSessionId, waitlist.eventSessionId),
						inArray(reservations.status, ['pending', 'processing', 'confirmed']),
						sameEmail(reservations.guestEmail)
					))
				),
				notExists(
					tx.select({ id: again.id }).from(again).where(and(
						eq(again.eventSessionId, waitlist.eventSessionId),
						gt(again.expiresAt, now),
						sameEmail(again.email)
					))
				)
			))
			.for('update', { of: waitlist, skipLocked: true });

		// Whether a new request can be made there, as the page of the event decides: it is what the email offers.
		const seatings = ended.length > 0 ? await seatingsWaitedFor([...new Set(ended.map((row) => row.seatingId))]) : [];
		const open = new Set(seatings.filter((seating) => seating.refusal === null).map((seating) => seating.id));
		const due = ended.filter((row) => open.has(row.seatingId));

		for (const row of due) {
			await queueEmail(
				endedEmail(
					{ email: row.email },
					{
						event: { id: row.eventId, timeZone: row.timeZone, titleEn: row.titleEn, titleFr: row.titleFr },
						startTime: row.startTime,
					}
				),
				tx
			);
			await tx.update(waitlist).set({ endedToldAt: now }).where(eq(waitlist.id, row.id));
		}

		return { told: due.length };
	});
}

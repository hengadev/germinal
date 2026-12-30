import { and, eq, gt, gte, isNull, lte, sql } from 'drizzle-orm';
import { db } from '../db';
import { events, eventSessions, waitlist } from '../db/schema';
import { queueEmail } from '../jobs/process-email-queue';
import { endedEmail } from './waitlist-message';

/** How far back a request that ran out is still told: an hourly job, with a day to spare. */
const TELL_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Tell the guests whose 7-day request ended without a place (issue 076). Only entries that ran
 * out within the last day, still waiting, not yet told, and whose Seating's bookings are still
 * open: one that ended because its bookings closed gets nothing. The email and the stamp
 * `ended_told_at` commit together, so nobody is told twice, even when the job runs twice.
 */
export async function tellEndedWaitlistEntries(now: Date = new Date()): Promise<{ told: number }> {
	return db.transaction(async (tx) => {
		const due = await tx
			.select({
				id: waitlist.id,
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
				sql`${eventSessions.startTime} - make_interval(hours => coalesce(${events.bookingClosesHoursBefore}, 0)) > ${now.toISOString()}::timestamptz`
			))
			.for('update', { of: waitlist, skipLocked: true });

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

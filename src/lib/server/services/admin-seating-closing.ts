/**
 * An Admin closes a Seating to online bookings, or reopens it, from the event editor. The same
 * writes and Journal lines as in the Staff app, without its limit to the current Day.
 */
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { events, eventServices, eventSessions } from '../db/schema';
import { hourOf } from '#lib/utils/french-dates.ts';
import { recordAuditLog } from './audit-log';
import { setSeatingBookingsClosed } from './staff-portal';

export async function setSeatingClosedByAdmin(input: {
	eventId: string;
	seatingId: string;
	closed: boolean;
	adminId: string;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
	const { eventId, seatingId, closed, adminId } = input;
	const result = await setSeatingBookingsClosed({
		eventId,
		seatingIds: [seatingId],
		closed,
		actorId: adminId,
		day: null,
		admin: true,
	});
	if (!result.ok) return result;
	// Nothing written: a colleague had closed it already, and it stays theirs.
	if (result.written.length > 0) {
		await recordAuditLog({
			adminId,
			action: closed ? 'seating.close_bookings' : 'seating.reopen_bookings',
			entityType: 'session',
			entityId: seatingId,
			metadata: { seatingIds: result.written },
		});
	}
	if (closed) return { ok: true, message: 'Le site ne prend plus de réservation pour cette séance.' };

	const [seating] = await db
		.select({ kind: eventServices.kind, startTime: eventSessions.startTime, timeZone: events.timeZone })
		.from(eventSessions)
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(eq(eventSessions.id, seatingId));
	const meal = seating.kind === 'lunch' ? 'déjeuner' : 'dîner';
	return { ok: true, message: `Le ${meal} de ${hourOf(seating.startTime, seating.timeZone)} est rouvert aux réservations.` };
}

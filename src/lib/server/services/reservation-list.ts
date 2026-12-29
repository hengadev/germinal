/**
 * The list of the Reservations of the admin, a page at a time, and the rows of its file.
 *
 * The search of the lists works in the server's code, not in the database: the few columns
 * it needs are read for every Reservation, then the whole rows of those shown only.
 */
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { events, eventSessions, reservations } from '../db/schema';
import { giftCardPaidAtDoor } from './door-payments';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { adminSeatingTitle, hasOwnTitle } from '#lib/utils/seating-title.ts';
import type { ArrangedReservation } from '#lib/utils/reservation-arrange.ts';

/** Every Reservation, as `arrangeReservations` reads them. */
export async function reservationsToArrange(): Promise<ArrangedReservation[]> {
	const rows = await db
		.select({
			id: reservations.id,
			guestName: reservations.guestName,
			guestFirstName: reservations.guestFirstName,
			guestLastName: reservations.guestLastName,
			guestEmail: reservations.guestEmail,
			guestPhone: reservations.guestPhone,
			status: reservations.status,
			isComp: reservations.isComp,
			balanceAmount: reservations.balanceAmount,
			balanceSettledAmount: reservations.balanceSettledAmount,
			giftCardPaidAtDoor,
			currency: reservations.currency,
			createdAt: reservations.createdAt,
			seatingId: reservations.eventSessionId,
			seatingTitleFr: eventSessions.titleFr,
			seatingTitleEn: eventSessions.titleEn,
			startTime: eventSessions.startTime,
			endTime: eventSessions.endTime,
			eventTitleFr: events.titleFr,
			eventTitleEn: events.titleEn,
			timeZone: events.timeZone
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(eventSessions.id, reservations.eventSessionId))
		.innerJoin(events, eq(events.id, eventSessions.eventId));

	// Once for each Seating: writing its date for each of thousands of bookings is felt.
	const titles = new Map<string, { sessionTitle: string; seatingTitle: string }>();
	return rows.map((row: (typeof rows)[number]) => {
		const { seatingTitleFr, seatingTitleEn, eventTitleFr, eventTitleEn, ...rest } = row;
		let title = titles.get(row.seatingId);
		if (!title) {
			const seating = { titleFr: seatingTitleFr, titleEn: seatingTitleEn, startTime: row.startTime };
			const sessionTitle = adminSeatingTitle(seating, { timeZone: row.timeZone });
			title = { sessionTitle, seatingTitle: hasOwnTitle(seating) ? sessionTitle : '' };
			titles.set(row.seatingId, title);
		}
		return {
			...rest,
			...title,
			eventTitle: adminEventTitle({ titleFr: eventTitleFr, titleEn: eventTitleEn }),
			// Found by the English names too.
			searchAlso: [eventTitleEn, seatingTitleEn]
		};
	});
}

/** The whole rows of these Reservations, in the order of `ids`. One erased since is left out. */
export async function reservationsInOrder(ids: string[]) {
	if (ids.length === 0) return [];
	const rows = await db.query.reservations.findMany({
		where: inArray(reservations.id, ids),
		extras: { giftCardPaidAtDoor: giftCardPaidAtDoor.as('gift_card_paid_at_door') },
		with: { eventSession: { with: { event: true } }, payment: true }
	});
	const byId = new Map(rows.map((row: (typeof rows)[number]) => [row.id, row]));
	return ids.flatMap((id) => (byId.has(id) ? [byId.get(id) as (typeof rows)[number]] : []));
}

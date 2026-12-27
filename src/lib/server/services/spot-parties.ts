/**
 * Parties added on the spot, Walk-ins and Comps made there: what to say once one is saved.
 */
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { eventServices, eventSessions, events, reservations } from '../db/schema';
import { guests, seatingTime, wholeHours } from '#lib/components/staff/arrivees/helpers.ts';
import { balanceToCollect } from '#lib/utils/balance-due.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { giftCardPaidAtDoor } from './door-payments';

/**
 * What the door is told once a party is saved: who, how many, for which meal, what to
 * collect, and whether the Seating now holds more than it has places. Read from what is
 * saved, not from what was typed: a colleague may have added a party meanwhile.
 */
export async function spotPartySaved(
	reservationId: string
): Promise<{ reservationId: string; message: string } | null> {
	const [party] = await db
		.select({
			guestName: reservations.guestName,
			quantity: reservations.quantity,
			status: reservations.status,
			isComp: reservations.isComp,
			balanceAmount: reservations.balanceAmount,
			balanceSettledAmount: reservations.balanceSettledAmount,
			giftCardPaidAtDoor,
			currency: reservations.currency,
			seatingId: eventSessions.id,
			startTime: eventSessions.startTime,
			capacity: eventSessions.totalCapacity,
			meal: eventServices.kind,
			timeZone: events.timeZone,
		})
		.from(reservations)
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(eq(reservations.id, reservationId));
	// Removed or cancelled since: there is nothing left to tell.
	if (!party) return null;

	const [{ booked }] = await db
		.select({ booked: sql<number>`coalesce(sum(${reservations.quantity}), 0)::int` })
		.from(reservations)
		.where(and(eq(reservations.eventSessionId, party.seatingId), eq(reservations.status, 'confirmed')));

	const time = seatingTime({ startTime: party.startTime.toISOString() }, party.timeZone);
	const meal = party.meal === 'lunch' ? 'déjeuner' : 'dîner';
	const sentences = [`${party.guestName}, ${guests(party.quantity)} : ${meal} de ${time}.`];
	const due = balanceToCollect(party);
	if (due) sentences.push(`${formatCurrency(due, party.currency, 'fr-FR')} à encaisser.`);
	if (party.capacity !== null && booked > party.capacity) {
		sentences.push(`${guests(booked)} pour ${party.capacity} ${party.capacity === 1 ? 'place' : 'places'}.`);
	}
	return { reservationId, message: wholeHours(sentences.join(' ')) };
}

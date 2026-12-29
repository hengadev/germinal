/**
 * Parties added on the spot, Walk-ins and Comps made there: what to say once one is saved,
 * and how to remove one added by mistake.
 */
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from '../db';
import { auditLog, checkIns, eventDays, eventServices, eventSessions, events, reservations } from '../db/schema';
import type { StaffAccess } from '#lib/staff/access.ts';
import { guests, seatingTime } from '#lib/components/staff/arrivees/helpers.ts';
import { wholeHours } from '#lib/utils/french-dates.ts';
import { balanceToCollect, paidOnSite } from '#lib/utils/balance-due.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { paidOnSiteOf } from './balance';
import { giftCardPaidAtDoor } from './door-payments';
import { removeReservationTransition } from './reservation-transitions';
import type { DayGuestList } from './day-guest-list';

/** A Walk-in, or a Comp made on the spot: an invitation made ahead has the origin « online ». */
const addedOnTheSpot = or(
	eq(reservations.origin, 'walk_in'),
	and(eq(reservations.origin, 'staff'), eq(reservations.isComp, true))
);

const REMOVED = 'reservation.remove';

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

/**
 * Tells which parties of the Day this person may remove: those they added, and, for whoever
 * corrects mistakes, every party added on the spot.
 */
export async function withRemovable(access: StaffAccess, list: DayGuestList, actorId: string): Promise<DayGuestList> {
	const parties = list.seatings.flatMap((seating) => seating.parties);
	const ids = parties.flatMap((party) => (party.id ? [party.id] : []));
	if (ids.length === 0) return list;
	const rows: { id: string }[] = await db
		.select({ id: reservations.id })
		.from(reservations)
		.where(
			and(
				inArray(reservations.id, ids),
				addedOnTheSpot,
				access.can('correct_mistake') ? undefined : eq(reservations.madeBy, actorId)
			)
		);
	const removable = new Set(rows.map((row) => row.id));
	for (const party of parties) {
		if (party.id && removable.has(party.id)) party.removable = true;
	}
	return list;
}

export type RemovalResult =
	/** Without a name once the party is gone: whoever asked has it on screen. */
	| { ok: true; guestName?: string; message: string; alreadyRemoved?: true }
	| { ok: false; error: string };

const NOT_ALLOWED = { ok: false as const, error: 'Vous n’avez pas la permission de retirer ce groupe.' };

/** The answer to the second of two removals: the party is gone, as was asked. */
async function removedBefore(tx: typeof db, eventId: string, reservationId: string): Promise<RemovalResult> {
	const [line] = await tx
		.select({ id: auditLog.id })
		.from(auditLog)
		.where(
			and(
				eq(auditLog.action, REMOVED),
				eq(auditLog.entityId, reservationId),
				sql`${auditLog.metadata}->>'eventId' = ${eventId}`
			)
		);
	if (!line) return { ok: false, error: 'Réservation introuvable.' };
	return { ok: true, message: 'Ce groupe avait déjà été retiré.', alreadyRemoved: true };
}

/**
 * Remove a whole party added on the spot, by whoever added it or whoever corrects mistakes,
 * during its Day. Refused once anything was collected, on the terminal or by gift card: that
 * has to be undone first. Nobody is written to, not even the waitlist.
 */
export async function removeSpotParty(input: {
	access: StaffAccess;
	eventId: string;
	reservationId: string;
	actorId: string;
}): Promise<RemovalResult> {
	const { access, eventId, reservationId, actorId } = input;
	if (!access.can('guest_list')) return NOT_ALLOWED;

	return db.transaction(async (tx: typeof db) => {
		// The Reservation's row first, then its Seating's, like every service that touches
		// arrivals and places. Locked alone: joined, a Move made meanwhile would hide it.
		const [party] = await tx.select().from(reservations).where(eq(reservations.id, reservationId)).for('update');
		if (!party) return removedBefore(tx, eventId, reservationId);

		const [seating] = await tx
			.select({ eventId: eventSessions.eventId, startTime: eventSessions.startTime, day: eventDays.date })
			.from(eventSessions)
			.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.where(eq(eventSessions.id, party.eventSessionId));

		if (!seating || seating.eventId !== eventId) {
			return { ok: false as const, error: 'Réservation introuvable.' };
		}
		if (party.madeBy !== actorId && !access.can('correct_mistake')) return NOT_ALLOWED;
		if (access.day === null || String(seating.day) !== access.day) {
			return { ok: false as const, error: "Cette réservation n'est pas pour le jour en cours." };
		}
		const onTheSpot = party.origin === 'walk_in' || (party.origin === 'staff' && party.isComp);
		if (!onTheSpot || party.status !== 'confirmed') {
			return { ok: false as const, error: 'Ce groupe ne peut pas être retiré.' };
		}
		if (party.balanceSettledAt !== null || paidOnSite(await paidOnSiteOf(tx, reservationId, party)) > 0) {
			return { ok: false as const, error: 'Annulez d’abord le règlement.' };
		}
		const [{ arrived }] = await tx
			.select({ arrived: sql<number>`coalesce(sum(${checkIns.guests}), 0)::int` })
			.from(checkIns)
			.where(and(eq(checkIns.reservationId, reservationId), isNull(checkIns.undoneAt)));
		if (arrived < party.quantity) {
			return { ok: false as const, error: 'Tout le groupe n’est pas entré : il ne peut pas être retiré.' };
		}

		await removeReservationTransition(tx, reservationId);
		// In the same transaction: the line of the Journal is all that is left of the party. It
		// keeps no name, as no line does.
		await tx.insert(auditLog).values({
			adminId: actorId,
			action: REMOVED,
			entityType: 'reservation',
			entityId: reservationId,
			metadata: {
				eventId,
				quantity: party.quantity,
				seatingId: party.eventSessionId,
				seatingStart: seating.startTime.toISOString(),
				origin: party.isComp ? 'comp' : party.origin,
				balanceAmount: party.balanceAmount,
				addedBy: party.madeBy,
			},
		});

		const freed = party.quantity === 1 ? 'la place est libérée' : `les ${party.quantity} places sont libérées`;
		return { ok: true as const, guestName: party.guestName, message: `Retiré : ${freed}.` };
	});
}

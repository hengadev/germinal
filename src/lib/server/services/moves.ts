/**
 * Moves: a Reservation goes to another Seating of the same Service on the
 * same Day — same menu, same price, so nothing paid or owed changes. The
 * Reservation keeps its access Token (the Ticket still works), its
 * Check-ins and its Balance; only the Seating changes, and the Move is
 * attributed to who made it and when. Any other Seating (another Service,
 * another Day) is refused.
 *
 * Two doors, one Move: Staff move during the Day under way, with the
 * permission (`moveReservation`); an Admin from the moment it is booked
 * until its meal is over (`moveReservationAsAdmin`). Each has its own
 * refusals; the locks, the seats, the trace and the email are shared.
 */
import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { eventDays, eventServices, eventSessions, events, reservations } from '../db/schema';
import type { StaffAccess } from '#lib/staff/access.ts';
import { recordAuditLog } from './audit-log';
import { lockAndDecrementSeatingAllowingOverflow } from './reservations';
import { restoreCapacity, seatsHeld } from './reservation-transitions';
import { sendReservationModifiedEmail } from './email';
import { logger } from '#lib/server/logger.ts';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import { formatDay, hourOf } from '#lib/utils/french-dates.ts';
import { mealIsOver } from '#lib/utils/moves.ts';

/** Whether the Guest is told by email; null when they left no address. */
type MoveEmail = 'sent' | 'failed' | null;

type Refused = { ok: false; error: string };

export type MoveResult = { ok: true; email: MoveEmail } | Refused;

export type AdminMoveResult =
	| {
			ok: true;
			email: MoveEmail;
			guestName: string;
			/** The hour they are now expected at, « 21 h 15 ». */
			hour: string;
			/** What the new Seating has left with them in: negative when exceeded, null without a limit. */
			seatsLeft: number | null;
	  }
	| Refused;

interface MoveInput {
	reservationId: string;
	toSeatingId: string;
	actorId: string;
	now?: Date;
}

/** A Seating with the meal, the Day and the Event it is of. */
const seatingColumns = {
	id: eventSessions.id,
	startTime: eventSessions.startTime,
	endTime: eventSessions.endTime,
	totalCapacity: eventSessions.totalCapacity,
	titleFr: eventSessions.titleFr,
	titleEn: eventSessions.titleEn,
	serviceId: eventServices.id,
	day: eventDays.date,
	eventId: events.id,
	timeZone: events.timeZone,
	eventTitleEn: events.titleEn,
	eventTitleFr: events.titleFr,
};

interface MoveSeating {
	id: string;
	startTime: Date;
	endTime: Date;
	totalCapacity: number | null;
	titleFr: string | null;
	titleEn: string | null;
	serviceId: string;
	day: string;
	eventId: string;
	timeZone: string;
	eventTitleEn: string | null;
	eventTitleFr: string | null;
}

/** What a door decides on, read under the locks. */
interface MoveCase {
	status: string;
	guestName: string;
	from: MoveSeating;
	/** Undefined once the Seating has been deleted. */
	to: MoveSeating | undefined;
	/** Every Seating of the meal it is booked for. */
	meal: { endTime: Date }[];
}

/** The Move itself, once `refusal` has found nothing to say against it. */
async function move(input: MoveInput, refusal: (found: MoveCase) => string | null): Promise<AdminMoveResult> {
	const { reservationId, toSeatingId, actorId } = input;
	const now = input.now ?? new Date();

	const result = await db.transaction(async (tx: typeof db) => {
		// Two simultaneous Moves cannot interleave. Locked alone: joined to its
		// Seating, the row would be missed when another Move has just changed it.
		const [party] = await tx
			.select({
				seatingId: reservations.eventSessionId,
				status: reservations.status,
				quantity: reservations.quantity,
				guestEmail: reservations.guestEmail,
				guestName: reservations.guestName,
				locale: reservations.locale,
				accessToken: reservations.accessToken,
			})
			.from(reservations)
			.where(eq(reservations.id, reservationId))
			.for('update');
		if (!party) return { ok: false as const, error: 'Réservation introuvable.' };

		// Lock both Seating rows in a consistent order (by id) so two Moves
		// in opposite directions cannot deadlock. Before they are read: a
		// Seating deleted meanwhile is then seen to be gone.
		for (const id of [...new Set([party.seatingId, toSeatingId])].sort()) {
			await tx.select({ id: eventSessions.id }).from(eventSessions).where(eq(eventSessions.id, id)).for('update');
		}
		const seatings: MoveSeating[] = await tx
			.select(seatingColumns)
			.from(eventSessions)
			.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.innerJoin(events, eq(eventSessions.eventId, events.id))
			.where(inArray(eventSessions.id, [party.seatingId, toSeatingId]));
		const from = seatings.find((seating) => seating.id === party.seatingId);
		const to = seatings.find((seating) => seating.id === toSeatingId);
		if (!from) return { ok: false as const, error: 'Réservation introuvable.' };
		const meal = await tx
			.select({ endTime: eventSessions.endTime })
			.from(eventSessions)
			.where(eq(eventSessions.serviceId, from.serviceId));

		const error = refusal({ status: party.status, guestName: party.guestName, from, to, meal });
		if (error !== null || !to) return { ok: false as const, error: error ?? 'Cet horaire n’existe plus.' };

		// Release on the old Seating, take on the new one: the new Seating
		// may be exceeded, with the counter floored at 0 as for Walk-ins.
		// The Reservation leaves its Seating first, so the release on the old
		// one counts the seats still held there without it.
		await tx
			.update(reservations)
			.set({ eventSessionId: toSeatingId, lastMovedAt: now, lastMovedBy: actorId, updatedAt: now })
			.where(eq(reservations.id, reservationId));
		await restoreCapacity(tx, party.seatingId, party.quantity);
		await lockAndDecrementSeatingAllowingOverflow(tx, toSeatingId, party.quantity);

		const held = (await seatsHeld(tx, [toSeatingId])).get(toSeatingId) ?? 0;
		return {
			ok: true as const,
			party,
			from,
			to,
			seatsLeft: to.totalCapacity === null ? null : to.totalCapacity - held,
		};
	});

	if (!result.ok) return result;
	const { party, from, to, seatsLeft } = result;

	// The hours are kept with the ids: the Journal still says them once a
	// Seating has another hour, or is deleted.
	const at = (seating: MoveSeating) => ({ start: seating.startTime.toISOString(), timeZone: seating.timeZone });
	await recordAuditLog({
		adminId: actorId,
		action: 'reservation.moved',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: {
			reservationId,
			fromSeatingId: from.id,
			toSeatingId,
			quantity: party.quantity,
			from: at(from),
			to: at(to),
		},
	});

	return {
		ok: true,
		email: await tellGuest(reservationId, party, to),
		guestName: party.guestName,
		hour: hourOf(to.startTime, to.timeZone),
		seatsLeft,
	};
}

/** The « Réservation modifiée » email. The Move is done: a failure is told, never thrown. */
async function tellGuest(
	reservationId: string,
	party: { guestEmail: string | null; guestName: string; locale: string | null; accessToken: string },
	to: MoveSeating
): Promise<MoveEmail> {
	if (!party.guestEmail) return null;
	// Issue 025: the email is written in the Guest's language, defaulting
	// to English when it is unknown (null).
	const lang = party.locale === 'fr' ? 'fr' : 'en';
	try {
		const left = await sendReservationModifiedEmail({
			guestEmail: party.guestEmail,
			guestName: party.guestName,
			eventTitle: (lang === 'fr' ? to.eventTitleFr || to.eventTitleEn : to.eventTitleEn || to.eventTitleFr) || '',
			// An untitled Seating gets its derived title, never a blank line.
			sessionTitle: seatingTitle(to, lang, { timeZone: to.timeZone }),
			sessionStartTime: to.startTime,
			timeZone: to.timeZone,
			reservationId,
			accessToken: party.accessToken,
			locale: party.locale as 'fr' | 'en' | null,
		});
		return left ? 'sent' : 'failed';
	} catch (err) {
		logger.error({ err, reservationId }, 'Failed to send the modified reservation email');
		return 'failed';
	}
}

/**
 * A Staff member's Move, on the Day under way. Refused with a French
 * message when the actor lacks the Move permission, the Reservation isn't
 * confirmed or isn't on the Day under way, or the target Seating is of
 * another Service or another Day.
 */
export async function moveReservation(
	input: MoveInput & { access: StaffAccess; eventId: string }
): Promise<MoveResult> {
	const { access, eventId } = input;
	if (!access.can('move')) {
		return { ok: false, error: "Vous n'avez pas la permission de déplacer une réservation." };
	}
	const result = await move(input, ({ status, from, to }) => {
		if (from.eventId !== eventId) return 'Réservation introuvable.';
		if (status !== 'confirmed') return 'Cette réservation n’est pas confirmée.';
		if (access.day === null || String(from.day) !== access.day) {
			return "Cette réservation n'est pas pour le jour en cours.";
		}
		if (to?.id === from.id) return 'La réservation est déjà sur cette séance.';
		if (to?.serviceId !== from.serviceId) {
			return 'Cette séance ne fait pas partie du même service du jour en cours.';
		}
		return null;
	});
	return result.ok ? { ok: true, email: result.email } : result;
}

/**
 * An Admin's Move, before the Day as well as during it; the caller has
 * checked that they are one. `fromSeatingId` is the Seating their page
 * showed as the present one: when a colleague has moved the Guest since,
 * nothing moves and nobody is written to again.
 */
export async function moveReservationAsAdmin(input: MoveInput & { fromSeatingId: string }): Promise<AdminMoveResult> {
	const now = input.now ?? new Date();
	return move({ ...input, now }, ({ status, guestName, from, to, meal }) => {
		if (status === 'cancelled') return 'Cette réservation a été annulée : elle ne peut plus être déplacée.';
		if (status !== 'confirmed') return 'Cette réservation n’est pas confirmée.';
		const hour = hourOf(from.startTime, from.timeZone);
		if (from.id !== input.fromSeatingId) {
			return `Cette réservation a déjà été déplacée : on attend ${guestName} à ${hour}.`;
		}
		if (mealIsOver(meal, now)) return 'Ce repas est terminé : la réservation ne peut plus être déplacée.';
		if (!to) return 'Cet horaire n’existe plus. Choisissez-en un autre.';
		if (to.id === from.id) return `On attend déjà ${guestName} à ${hour}.`;
		if (to.eventId !== from.eventId || String(to.day) !== String(from.day)) {
			return 'Cet horaire n’est pas le même jour. Choisissez-en un autre.';
		}
		if (to.serviceId !== from.serviceId) return 'Cet horaire est celui d’un autre repas. Choisissez-en un autre.';
		if (to.endTime <= now) return 'Cet horaire est déjà terminé. Choisissez-en un autre.';
		return null;
	});
}

/** What « Déplacer » shows on the page of a Reservation. */
export interface MoveChoices {
	/** « Dîner du samedi 26 décembre ». */
	meal: string;
	fromSeatingId: string;
	/** In order; the present one is among them. `onSale`: the public site shows it. */
	times: { id: string; hour: string; seatsLeft: number | null; onSale: boolean }[];
}

/**
 * The times an Admin can move this Reservation to, by the rules of
 * `moveReservationAsAdmin`; null when there is nothing to offer: not
 * confirmed, a meal that is over, or no other time that is not.
 */
export async function moveChoices(
	reservation: { status: string; eventSessionId: string },
	now: Date = new Date()
): Promise<MoveChoices | null> {
	if (reservation.status !== 'confirmed') return null;
	const [present] = await db
		.select({ serviceId: eventServices.id, kind: eventServices.kind, day: eventDays.date, timeZone: events.timeZone })
		.from(eventSessions)
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(eq(eventSessions.id, reservation.eventSessionId));
	if (!present) return null;

	const seatings: { id: string; startTime: Date; endTime: Date; totalCapacity: number | null; published: boolean }[] = await db
		.select({
			id: eventSessions.id,
			startTime: eventSessions.startTime,
			endTime: eventSessions.endTime,
			totalCapacity: eventSessions.totalCapacity,
			published: eventSessions.published,
		})
		.from(eventSessions)
		.where(eq(eventSessions.serviceId, present.serviceId))
		.orderBy(asc(eventSessions.startTime), asc(eventSessions.id));
	if (mealIsOver(seatings, now)) return null;
	const offered = seatings.filter(({ id, endTime }) => id === reservation.eventSessionId || endTime > now);
	if (offered.length < 2) return null;

	const held = await seatsHeld(db, offered.map(({ id }) => id));
	const day = formatDay(String(present.day), { weekday: 'long', day: 'numeric', month: 'long' });
	return {
		meal: `${present.kind === 'lunch' ? 'Déjeuner' : 'Dîner'} du ${day}`,
		fromSeatingId: reservation.eventSessionId,
		times: offered.map(({ id, startTime, totalCapacity, published }) => ({
			id,
			hour: hourOf(startTime, present.timeZone),
			seatsLeft: totalCapacity === null ? null : totalCapacity - (held.get(id) ?? 0),
			onSale: published,
		})),
	};
}

/**
 * Walk-ins (issue 020): a party that turns up without booking, seated and
 * recorded on the spot. The Reservation is confirmed at once, owes its full
 * price as its Balance, and a Check-in for the whole party is recorded in
 * the same transaction — the party is by definition already at the door.
 */
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { checkIns, eventDays, eventServices, eventSessions, reservations } from '../db/schema';
import type { StaffAccess } from '#lib/staff/access.ts';
import { createStaffReservation } from './reservations';
import { recordAuditLog } from './audit-log';
import { NAME_PART_MAX_LENGTH, joinName, nameFromInput } from '#lib/utils/person-name.ts';
import { phoneProblem } from '#lib/utils/phone.ts';

export type WalkInResult = { ok: true; reservationId: string } | { ok: false; error: string };

/**
 * Check a party seated on the spot (a Walk-in, or a Comp — issue 021)
 * before it reaches the database: a French message, or null when fine.
 * The limits are the columns' own, so a long paste never fails the insert.
 */
export function spotPartyError(input: {
	firstName?: string;
	lastName?: string;
	/** @deprecated One name, split at its first space. */
	name?: string;
	quantity: number;
	email?: string;
	phone?: string;
}): string | null {
	// At the door a first name or a last name alone is enough (« M. Dupont »).
	const { firstName, lastName } = nameFromInput(input);
	if (firstName === '' && lastName === '') return 'Le prénom ou le nom est obligatoire.';
	if (firstName.length > NAME_PART_MAX_LENGTH) return 'Le prénom est trop long.';
	if (lastName.length > NAME_PART_MAX_LENGTH) return 'Le nom est trop long.';
	if (!Number.isInteger(input.quantity) || input.quantity < 1) {
		return 'Le nombre de personnes doit être au moins 1.';
	}
	if (input.email !== undefined) {
		if (input.email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) {
			return "L'adresse e-mail n'est pas valide.";
		}
	}
	return phoneProblem(input.phone ?? '') ?? null;
}

/**
 * The answer to an attempt that the actor sends again, because the first answer never came
 * (issue 059: its id is on the Check-in it made). The party is not recorded twice, not even
 * changed meanwhile: that is a refusal. Null: this attempt has recorded nothing.
 */
export async function recordedAttempt(
	tx: typeof db,
	input: { clientId?: string; actorId: string; firstName: string; lastName: string; seatingId: string; quantity: number }
): Promise<WalkInResult | null> {
	if (input.clientId === undefined) return null;
	const [party] = await tx
		.select({
			id: reservations.id,
			seatingId: reservations.eventSessionId,
			guestName: reservations.guestName,
			quantity: reservations.quantity,
		})
		.from(checkIns)
		.innerJoin(reservations, eq(checkIns.reservationId, reservations.id))
		.where(and(eq(checkIns.clientId, input.clientId), eq(checkIns.checkedInBy, input.actorId)));
	if (!party) return null;

	const same =
		party.seatingId === input.seatingId &&
		party.quantity === input.quantity &&
		party.guestName === joinName(input.firstName, input.lastName);
	return same
		? { ok: true, reservationId: party.id }
		: { ok: false, error: 'Ce groupe est déjà enregistré, sans vos derniers changements.' };
}

/**
 * Seat a Walk-in: create the Reservation (origin 'walk_in', attributed to
 * the actor) and its whole-party Check-in in one transaction. The Seating
 * must belong to the Event and to the Day the actor works; one that has
 * already started is allowed. Refused with a French message when the actor
 * lacks the Walk-in permission.
 */
export async function createWalkIn(input: {
	access: StaffAccess;
	eventId: string;
	seatingId: string;
	firstName?: string;
	lastName?: string;
	/** @deprecated One name, split at its first space. */
	name?: string;
	quantity: number;
	email?: string;
	phone?: string;
	actorId: string;
	/** Id of the attempt: sent again, it records nothing more. */
	clientId?: string;
}): Promise<WalkInResult> {
	const { access, eventId, seatingId, quantity, email, phone, actorId, clientId } = input;
	const { firstName, lastName } = nameFromInput(input);

	if (!access.can('walk_in')) {
		return { ok: false, error: "Vous n'avez pas la permission d'ajouter un walk-in." };
	}
	const invalid = spotPartyError({ firstName, lastName, quantity, email, phone });
	if (invalid) return { ok: false, error: invalid };

	return db.transaction(async (tx: typeof db) => {
		const recorded = await recordedAttempt(tx, { clientId, actorId, firstName, lastName, seatingId, quantity });
		if (recorded) return recorded;

		const [seating] = await tx
			.select({ eventId: eventSessions.eventId, day: eventDays.date })
			.from(eventSessions)
			.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
			.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
			.where(eq(eventSessions.id, seatingId));

		if (!seating || seating.eventId !== eventId) {
			return { ok: false as const, error: 'Séance introuvable.' };
		}
		if (access.day === null || String(seating.day) !== access.day) {
			return { ok: false as const, error: "Cette séance n'est pas pour le jour en cours." };
		}

		const { reservation } = await createStaffReservation(
			{ kind: 'walk_in', sessionId: seatingId, firstName, lastName, quantity, email, phone, actorId },
			tx
		);

		// The whole party is by definition at the door: checked in as one,
		// by hand, in the same transaction as the Reservation.
		const [checkIn] = await tx
			.insert(checkIns)
			.values({ reservationId: reservation.id, guests: quantity, method: 'manual', checkedInBy: actorId, clientId })
			.returning({ id: checkIns.id });

		await recordAuditLog({
			adminId: actorId,
			action: 'walk_in.create',
			entityType: 'reservation',
			entityId: reservation.id,
			metadata: { seatingId, quantity, checkInId: checkIn.id },
		});

		return { ok: true as const, reservationId: reservation.id };
	});
}

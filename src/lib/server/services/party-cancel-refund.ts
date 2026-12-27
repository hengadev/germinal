/**
 * Cancel a party's Reservation, or refund part of what was paid and keep it,
 * from the Staff portal (issue 041) — the Arrivées card's ⋮ menu. The rules
 * are shared (`cancelWithRefund`, `refundWithoutCancelling`); here is what
 * the portal adds: the `cancel_refund` permission, and only a Reservation of
 * this Event's current Day. Also carries the refund figures each party card shows
 * (what was paid online, what remains refundable, the policy's suggestion).
 */
import { eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { eventDays, eventServices, eventSessions, events, reservations } from '../db/schema';
import type { StaffAccess } from '#lib/staff/access.ts';
import type { DayGuestList } from './day-guest-list';
import { CancellationError, cancelWithRefund } from './cancellation';
import { depositsPaid } from './deposit';
import { refundWithoutCancelling, type RefundResult } from './refunds';
import { recordAuditLog } from './audit-log';
import { refundPolicyOf } from '#lib/utils/refund-policy.ts';
import {
	cancellationPreFill,
	type CancelledBy,
} from '#lib/utils/cancellation-refund.ts';
import { cancelledFr, heldTotal } from '#lib/utils/deposit-refund.ts';
import { guestReach, type GuestContact } from '#lib/utils/guest-notice.ts';
import { doorPlans } from './door-payments';
import { logger } from '../logger';

export type PartyActionResult =
	| {
			ok: true;
			message: string;
			/** Money is still owed: the message asks for something. */
			unfinished?: true;
	  }
	| { ok: false; error: string };

/** The permission both actions need, re-resolved server-side. */
function refusal(access: StaffAccess): string | null {
	if (!access.can('cancel_refund')) {
		return "Vous n'avez pas la permission d'annuler ou de rembourser une réservation.";
	}
	return null;
}

/** The Reservation's currency when it belongs to this Event's current Day (null: it doesn't). */
export async function currentDayReservation(
	access: StaffAccess,
	eventId: string,
	reservationId: string
): Promise<string | null> {
	const [row] = await db
		.select({ rowEventId: eventSessions.eventId, day: eventDays.date, currency: reservations.currency })
		.from(reservations)
		.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.where(eq(reservations.id, reservationId))
		.limit(1);
	if (!row || row.rowEventId !== eventId) return null;
	return access.day !== null && String(row.day) === access.day ? row.currency : null;
}

/**
 * Cancel a party's Reservation with the confirmed refund — the admin
 * `cancel` action's logic: `cancelledBy` guest with an amount in minor
 * units (0 allowed), or germinal for the whole refundable amount.
 */
export async function cancelParty(input: {
	access: StaffAccess;
	eventId: string;
	reservationId: string;
	cancelledBy: CancelledBy;
	/** Minor units; required when `cancelledBy` is 'guest'. */
	amount?: number;
	actorId: string;
	now?: Date;
}): Promise<PartyActionResult> {
	const denied = refusal(input.access);
	if (denied) return { ok: false, error: denied };
	if (!(await currentDayReservation(input.access, input.eventId, input.reservationId))) {
		return { ok: false, error: "Cette réservation n'est pas pour le jour en cours." };
	}

	try {
		const result = await cancelWithRefund(
			input.reservationId,
			{ cancelledBy: input.cancelledBy, amount: input.amount, actorId: input.actorId, now: input.now }
		);
		await recordAuditLog({
			adminId: input.actorId,
			action: 'reservation.cancel',
			entityType: 'reservation',
			entityId: input.reservationId,
			metadata: {
				cancelledBy: result.cancelledBy,
				suggestedAmount: result.suggestedAmount,
				appliedAmount: result.appliedAmount,
				...(result.owedOtherwise > 0 ? { owedOtherwise: result.owedOtherwise } : {}),
				...(result.missing ? { missing: result.missing.amount } : {}),
				refundable: result.refundable,
			},
		});
		return {
			ok: true,
			message: cancelledFr(result, 'staff'),
			...(result.missing ? { unfinished: true as const } : {}),
		};
	} catch (err) {
		if (err instanceof CancellationError) return { ok: false, error: err.message };
		logger.error({ err, reservationId: input.reservationId }, 'Staff cancellation failed');
		return { ok: false, error: 'Échec de l’annulation de la réservation' };
	}
}

/** Give back part (or all) of what a party paid online, without cancelling. */
export async function refundParty(input: {
	access: StaffAccess;
	eventId: string;
	reservationId: string;
	/** Minor units. */
	amount: number;
	/** What the sheet said could still be given back, in minor units. */
	refundableShown: number;
	actorId: string;
	now?: Date;
}): Promise<RefundResult> {
	const denied = refusal(input.access);
	if (denied) return { ok: false, error: denied };
	if (!(await currentDayReservation(input.access, input.eventId, input.reservationId))) {
		return { ok: false, error: "Cette réservation n'est pas pour le jour en cours." };
	}
	return refundWithoutCancelling(input);
}

/**
 * Fill each party's refund figures (`paidOnline`, `refundable`,
 * `suggestedRefund`) for a viewer who can cancel/refund: the parties'
 * Deposits read at once, the Event's Refund Policy applied in memory. Parties
 * that paid nothing online (walk-ins, comps) get 0s: cancelling them
 * refunds nothing and « Rembourser » is not offered.
 */
export async function withRefundInfo(
	access: StaffAccess,
	eventId: string,
	list: DayGuestList,
	now: Date = new Date()
): Promise<DayGuestList> {
	if (!access.can('cancel_refund')) return list;

	const ids = list.seatings.flatMap((s) => s.parties).map((p) => p.id).filter((id): id is string => Boolean(id));
	const deposits = await depositsPaid(db, ids);
	const contacts: (GuestContact & { id: string })[] = ids.length
		? await db
				.select({
					id: reservations.id,
					guestEmail: reservations.guestEmail,
					guestPhone: reservations.guestPhone,
					notificationPreference: reservations.notificationPreference,
				})
				.from(reservations)
				.where(inArray(reservations.id, ids))
		: [];
	const reachOf = new Map(contacts.map((contact) => [contact.id, guestReach(contact)]));
	const door = await doorPlans(db, ids);
	const [event] = await db
		.select({
			refundPolicyType: events.refundPolicyType,
			refundPolicyTextEn: events.refundPolicyTextEn,
			refundPolicyTextFr: events.refundPolicyTextFr,
			refundPolicyTiers: events.refundPolicyTiers,
		})
		.from(events)
		.where(eq(events.id, eventId))
		.limit(1);
	const policy = refundPolicyOf(event ?? {});

	for (const seating of list.seatings) {
		for (const party of seating.parties) {
			if (!party.id) continue;
			const deposit = deposits.get(party.id);
			party.paidOnline = deposit?.paid ?? 0;
			party.refundable = deposit ? heldTotal(deposit.held) : 0;
			party.depositHeld = deposit?.held;
			party.guestReach = reachOf.get(party.id);
			party.doorCredit = door.get(party.id)?.credit;
			party.suggestedRefund =
				party.refundable > 0
					? cancellationPreFill({
							policy,
							seatingStart: new Date(seating.startTime),
							now,
							refundable: party.refundable,
						}).suggestedAmount
					: 0;
		}
	}
	return list;
}

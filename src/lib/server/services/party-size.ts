/**
 * Party size (issue 046): an Admin changes a confirmed Reservation's
 * number of Guests (a Staff permission comes later, issue 047's sibling).
 * The quote (lib/utils/party-size) prices the change; this service applies
 * it in one transaction under the Seating's row lock: additions take seats
 * with the overflow-allowing decrement (capacity warns, never refuses),
 * removals give them back. The Ticket is untouched. What was already paid
 * on site stays known: a party that grows owes the difference, one that
 * shrinks gets it back, on its gift card first. So does what is given back
 * of the Deposit: the gift card in the transaction, Stripe after it. After the
 * commit the Guest gets a « Réservation modifiée » email when they have
 * one.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import {
	checkIns,
	eventDays,
	eventServices,
	eventSessions,
	events,
	reservationExtras,
	reservations,
} from '../db/schema';
import { recordAuditLog } from './audit-log';
import { applyBalanceRevision, giftCardCreditRefusal, paidOnSiteOf } from './balance';
import { lockAndDecrementSeatingAllowingOverflow } from './reservations';
import { restoreCapacity } from './reservation-transitions';
import { refundAfterCancellation } from './cancellation-effects';
import { depositPaid, startRefund } from './deposit';
import { sendReservationModifiedEmail } from './email';
import { currentDayReservation } from './party-cancel-refund';
import { logger } from '#lib/server/logger.ts';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import { quotePartySize } from '#lib/utils/party-size.ts';
import type { BalanceRevision } from '#lib/utils/balance-due.ts';
import { heldTotal, type GiftCardRefusal, type MissingRefund } from '#lib/utils/deposit-refund.ts';
import { refundPolicyOf } from '#lib/utils/refund-policy.ts';

export type ChangeGuestsResult =
	| {
			ok: true;
			overflow: number;
			quantity: number;
			total: number;
			balance: number;
			onSite: BalanceRevision;
			currency: string;
			/** Given back of the Deposit, in cents. */
			refunded: number;
			/** What a gift card could not take back: in À traiter. */
			owedOtherwise: number;
			giftCardRefusal: GiftCardRefusal | null;
			/** What Stripe did not give back: in À traiter. */
			missing: MissingRefund | null;
	  }
	| { ok: false; error: string };

export async function changeGuests(input: {
	reservationId: string;
	quantity: number;
	actorId: string;
	/** The refund the Admin asked for, in cents (issue 047): clamped to
	 * the over-paid amount. */
	refundAmount?: number;
	/** Issue 048: a Staff member without cancel_refund cannot over-pay a
	 * removal — the quote refuses it instead. */
	allowOverPay?: boolean;
	now?: Date;
}): Promise<ChangeGuestsResult> {
	const { reservationId, quantity, actorId } = input;
	const now = input.now ?? new Date();

	// Email data filled inside the transaction, sent only once it commits:
	// a send failure must not fail the change. A box, so the transaction's
	// assignment is visible after it.
	const out: {
		email?: Parameters<typeof sendReservationModifiedEmail>[0];
		/** What the Journal says of the change, the refund apart. */
		change?: Record<string, unknown>;
		/** The gift card's part of the refund. */
		giftCardAmount: number;
	} = { giftCardAmount: 0 };
	// What Stripe gives back (issue 047), decided inside the transaction,
	// asked for after it.
	const refund: {
		amount: number;
		payment?: { id: string; stripePaymentIntentId: string; currency: string; refundedAmount: number };
		idempotencyKey?: string;
	} = { amount: 0 };

	const result = await db.transaction(async (tx: typeof db) => {
		// Lock the Reservation's row so a simultaneous change, cancellation
		// or Move cannot interleave.
		const [party] = await tx
			.select({
				status: reservations.status,
				quantity: reservations.quantity,
				totalAmount: reservations.totalAmount,
				balanceAmount: reservations.balanceAmount,
				balanceSettledAt: reservations.balanceSettledAt,
				balanceSettledAmount: reservations.balanceSettledAmount,
				currency: reservations.currency,
				isComp: reservations.isComp,
				guestEmail: reservations.guestEmail,
				guestName: reservations.guestName,
				locale: reservations.locale,
				accessToken: reservations.accessToken,
				seatingId: eventSessions.id,
				startTime: eventSessions.startTime,
				titleFr: eventSessions.titleFr,
				titleEn: eventSessions.titleEn,
				timeZone: events.timeZone,
				eventTitleEn: events.titleEn,
				eventTitleFr: events.titleFr,
				refundPolicyType: events.refundPolicyType,
				refundPolicyTextEn: events.refundPolicyTextEn,
				refundPolicyTextFr: events.refundPolicyTextFr,
				refundPolicyTiers: events.refundPolicyTiers,
			})
			.from(reservations)
			.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
			.innerJoin(events, eq(eventSessions.eventId, events.id))
			.where(eq(reservations.id, reservationId))
			.for('update', { of: reservations });

		if (!party) return { ok: false as const, error: 'Réservation introuvable.' };

		// The Deposit really paid online, by gift card and by bank card,
		// minus refunds (nothing for a Walk-in or a Comp).
		const deposit = await depositPaid(tx, reservationId);

		const [{ arrived }] = await tx
			.select({ arrived: sql<number>`coalesce(sum(${checkIns.guests}), 0)::int` })
			.from(checkIns)
			.where(and(eq(checkIns.reservationId, reservationId), isNull(checkIns.undoneAt)));

		// The Extras' share of the total (issue 068): per-person Extras keep
		// their booked quantity, so only the meal scales with the party.
		const [{ extrasTotal }] = await tx
			.select({ extrasTotal: sql<number>`coalesce(sum(${reservationExtras.unitPrice} * ${reservationExtras.quantity}), 0)::int` })
			.from(reservationExtras)
			.where(eq(reservationExtras.reservationId, reservationId));

		const quote = quotePartySize(
			{
				quantity: party.quantity,
				total: party.totalAmount,
				extrasTotal,
				depositPaid: heldTotal(deposit.held),
				balance: party.balanceAmount,
				...(await paidOnSiteOf(tx, reservationId, party)),
				isComp: party.isComp,
				checkedIn: arrived,
				status: party.status,
				refundPolicy: refundPolicyOf(party),
				seatingStart: party.startTime,
				now,
				allowOverPay: input.allowOverPay,
			},
			quantity
		);
		if (!quote.ok) return { ok: false as const, error: quote.error };

		const delta = quantity - party.quantity;
		let overflow = 0;
		if (delta > 0) {
			// Never refuse beyond capacity (ADR 0009): the counter is floored
			// at 0 and the caller is told how far past it went.
			const seating = await lockAndDecrementSeatingAllowingOverflow(tx, party.seatingId, delta);
			overflow =
				seating.availableCapacity === null
					? 0
					: Math.max(0, delta - seating.availableCapacity);
		} else if (delta < 0) {
			// The Reservation holds fewer seats first, then the release counts
			// what is really free (as for a cancellation).
			await tx
				.update(reservations)
				.set({ quantity, updatedAt: now })
				.where(eq(reservations.id, reservationId));
			await restoreCapacity(tx, party.seatingId, -delta);
		}

		const { onSite } = quote.quote;
		const settled = await applyBalanceRevision(tx, {
			reservationId,
			actorId,
			revision: onSite,
			balanceSettledAt: party.balanceSettledAt,
			now,
		});

		// The refund never exceeds what is over-paid by this change (issue
		// 047). The gift card gets its share here: whoever changes the party
		// next finds it already given back.
		const asked = Math.max(0, Math.min(input.refundAmount ?? 0, quote.quote.overPaid));
		const shares =
			asked > 0
				? await startRefund(tx, { reservationId, amount: asked, actorId })
				: { giftCard: 0, bankCard: 0, otherwise: 0, giftCardRefusal: null };
		out.giftCardAmount = shares.giftCard;
		if (shares.bankCard > 0 && deposit.payment) {
			refund.amount = shares.bankCard;
			refund.payment = deposit.payment;
			refund.idempotencyKey = `party-size:${reservationId}:${party.quantity}->${quantity}:${now.getTime()}`;
		}

		await tx
			.update(reservations)
			.set({
				quantity,
				totalAmount: quote.quote.total,
				balanceAmount: quote.quote.balance,
				// The Deposit shrinks with an over-paid change (issue 047): the
				// constraint wants deposit + balance = total, and what is over-
				// paid is refunded, so everything left is Deposit.
				depositAmount: quote.quote.total - quote.quote.balance,
				updatedAt: now,
				...settled,
			})
			.where(eq(reservations.id, reservationId));

		out.change = {
			reservationId,
			before: {
				quantity: party.quantity,
				total: party.totalAmount,
				balance: party.balanceAmount,
			},
			after: { quantity, total: quote.quote.total, balance: quote.quote.balance },
			overflow,
			...(onSite.giftCardCredit > 0 ? { giftCardCreditedBack: onSite.giftCardCredit } : {}),
			...(onSite.toGiveBack > 0 ? { givenBackOnSite: onSite.toGiveBack } : {}),
		};

		// Issue 025: the email is written in the Guest's language, defaulting
		// to English when it is unknown (null).
		const lang = party.locale === 'fr' ? 'fr' : 'en';
		out.email = {
			guestEmail: party.guestEmail,
			guestName: party.guestName ?? '',
			eventTitle:
				(lang === 'fr'
					? party.eventTitleFr || party.eventTitleEn
					: party.eventTitleEn || party.eventTitleFr) || '',
			sessionTitle: seatingTitle(
				{ titleEn: party.titleEn, titleFr: party.titleFr, startTime: party.startTime },
				lang,
				{ timeZone: party.timeZone }
			),
			sessionStartTime: party.startTime,
			timeZone: party.timeZone,
			reservationId,
			accessToken: party.accessToken,
			locale: party.locale as 'fr' | 'en' | null,
			partyChange: {
				quantity,
				balanceDue: onSite.toCollect,
				currency: party.currency,
			},
		};

		return {
			ok: true as const,
			overflow,
			quantity,
			total: quote.quote.total,
			balance: quote.quote.balance,
			onSite,
			currency: party.currency,
			refunded: shares.giftCard,
			owedOtherwise: shares.otherwise,
			giftCardRefusal: shares.giftCardRefusal,
			missing: null as MissingRefund | null,
		};
	}).catch(giftCardCreditRefusal);

	if (!result.ok) return result;

	// The refund goes through the cancellation path (issue 047), after the
	// commit and never under the Seating row lock. The idempotency key is
	// derived from the Reservation and the change, so a retried action
	// (which finds the quantity already changed and refunds nothing) can
	// never refund twice.
	if (refund.amount > 0 && refund.payment) {
		const byStripe = await refundAfterCancellation(refund.payment, refund.amount, refund.idempotencyKey!, actorId);
		result.refunded += byStripe.amount;
		result.missing = byStripe.missing;
	}

	// The Journal and the Guest are told of what was really given back.
	await recordAuditLog({
		adminId: actorId,
		action: 'reservation.change_guests',
		entityType: 'reservation',
		entityId: reservationId,
		metadata: {
			...out.change,
			...(result.refunded > 0 ? { refundAmount: result.refunded } : {}),
			...(out.giftCardAmount > 0 ? { giftCardAmount: out.giftCardAmount } : {}),
			...(result.missing ? { missing: result.missing.amount } : {}),
		},
	});

	const email = out.email;
	if (email?.partyChange && result.refunded > 0) {
		email.partyChange.refundedAmount = result.refunded;
		if (out.giftCardAmount > 0) email.partyChange.giftCardAmount = out.giftCardAmount;
	}
	if (email?.guestEmail) {
		try {
			await sendReservationModifiedEmail(email);
		} catch (err) {
			// The change itself is done and durable: only the notification
			// failed, and that must not fail the change.
			logger.error({ err, reservationId }, 'Failed to send the modified reservation email');
		}
	}
	return result;
}

/**
 * Change a party's size from the Staff portal (issue 048) — the Arrivées
 * card's ⋮ menu, behind the `change_party` permission, only for a
 * Reservation of this Event's current Day. A refund of the over-paid
 * amount further requires `cancel_refund`; without it the removal is
 * limited to the Balance. The audit entry and the Guest's email are
 * recorded by changeGuests.
 */
export async function changeParty(input: {
	access: import('#lib/staff/access.ts').StaffAccess;
	eventId: string;
	reservationId: string;
	quantity: number;
	/** Minor units; ignored unless the access also holds cancel_refund. */
	refundAmount?: number;
	actorId: string;
	now?: Date;
}): Promise<ChangeGuestsResult> {
	if (!input.access.can('change_party')) {
		return { ok: false, error: "Vous n'avez pas la permission de modifier le nombre de personnes." };
	}
	if (!(await currentDayReservation(input.access, input.eventId, input.reservationId))) {
		return { ok: false, error: "Cette réservation n'est pas pour le jour en cours." };
	}
	return changeGuests({
		reservationId: input.reservationId,
		quantity: input.quantity,
		actorId: input.actorId,
		// A refund needs cancel_refund as well (issue 048).
		refundAmount: input.access.can('cancel_refund') ? input.refundAmount : undefined,
		allowOverPay: input.access.can('cancel_refund'),
		now: input.now,
	});
}

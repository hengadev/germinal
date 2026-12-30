import { shownGuestName } from '#lib/utils/erased-guest.ts';
import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, MOCK_RESERVATIONS } from '#lib/mock-data.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { PageServerLoad, Actions } from './$types';
import { adminSeatingTitle } from '#lib/utils/seating-title.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { sql } from 'drizzle-orm';
import { cancellationPreFill, refundableAmount, type CancellationPreFill } from '#lib/utils/cancellation-refund.ts';
import { EMPTY_MANUAL_REFUND_POLICY, refundPolicyOf } from '#lib/utils/refund-policy.ts';
import {
	extrasTotalOf,
	loadReservationExtraChoices,
	loadReservationExtras,
	type ReservationExtraChoice,
} from '#lib/server/services/event-extras.ts';
import type { DepositHeld, DoorCredit } from '#lib/utils/deposit-refund.ts';
import { guestReach } from '#lib/utils/guest-notice.ts';
import type { MoneyAlert } from '#lib/server/services/money-alerts.ts';
import type { MoveChoices } from '#lib/server/services/moves.ts';
import { placesLeftFr } from '#lib/utils/moves.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import { guestKeyFromEmail, normaliseEmail } from '#lib/utils/guest-email.ts';
import { nameOf as namePartsOf } from '#lib/utils/person-name.ts';

/** The Journal's line of « Renvoyer le billet »; the page shows the last one. */
const TICKET_SENT = 'reservation.ticket_sent';

/** What À traiter says that this Reservation is owed. */
type RefundOwed = Pick<MoneyAlert, 'kind' | 'amount' | 'detail'> & {
	/** For « C’est rendu »; null when the button is not offered. */
	upTo: number | null;
	stripeSays: string | null;
	guestWasTold: boolean;
	unanswered: boolean;
};

/** Only an active Reservation gets the cancel screen's pre-fill. */
function isCancellable(status: string): boolean {
	return status !== 'cancelled' && status !== 'expired';
}

export const load: PageServerLoad = async ({ params, locals }) => {
	// Carries Dietary Requirements (health data, issue 041): Admins only.
	requireAdmin(locals);
	if (env.USE_MOCK_DATA) {
		// Mock mode - find reservation by ID
		const reservation = MOCK_RESERVATIONS.find(r => r.id === params.id);

		if (!reservation) {
			throw error(404, 'Cette réservation n’existe plus. Rechargez la page.');
		}

		// Find the session from MOCK_SESSIONS
		const session = MOCK_SESSIONS.find(s => s.id === reservation.eventSessionId);

		if (!session) {
			throw error(404, 'Séance introuvable');
		}

		// Find the event from MOCK_EVENTS
		const event = MOCK_EVENTS.find(e => e.id === session.eventId);

		if (!event) {
			throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
		}

		const mockPayment = {
			amount: reservation.totalAmount,
			refundedAmount: reservation.paymentStatus === 'refunded' ? reservation.totalAmount : null,
			status: reservation.paymentStatus,
		};
		// Mock Events carry no Refund Policy: an empty manual one.
		const cancellation: CancellationPreFill | null = isCancellable(reservation.status)
			? cancellationPreFill({
				policy: EMPTY_MANUAL_REFUND_POLICY,
				seatingStart: session.startTime,
				now: new Date(),
				refundable: refundableAmount(mockPayment),
			})
			: null;

		return {
			cancellation,
			tags: [] as string[],
			guestKey: guestKeyFromEmail(reservation.guestEmail),
			ticket: {
				resendable: reservation.status === 'confirmed' && session.endTime > new Date(),
				ways: { email: reservation.guestEmail as string | null, sms: null as string | null },
				lastSent: null as { at: string; by: string | null } | null,
			},
			move: null as MoveChoices | null,
			extraChoices: [] as ReservationExtraChoice[],
			refundOwed: null as RefundOwed | null,
			party: {
				depositPaid: refundableAmount(mockPayment),
				depositHeld: { giftCard: 0, bankCard: refundableAmount(mockPayment), lost: 0, giftCardRefusal: null } as DepositHeld,
				guestReach: guestReach({ ...reservation, notificationPreference: 'both' }),
				doorCredit: null as DoorCredit | null,
				checkedIn: 0,
				availableCapacity: null as number | null,
				totalCapacity: null as number | null,
				// Issue 047: the over-paid refund suggestion needs the policy and
				// the Seating's start. Mock Events carry no policy.
				refundPolicy: EMPTY_MANUAL_REFUND_POLICY,
				seatingStart: session.startTime.toISOString()
			},
			reservation: {
				id: reservation.id,
				guestName: shownGuestName(reservation.guestName),
				...namePartsOf({ firstName: null, lastName: null, fullName: reservation.guestName }),
				guestEmail: reservation.guestEmail,
				guestPhone: reservation.guestPhone,
				quantity: reservation.quantity,
				totalAmount: reservation.totalAmount,
				// Mock rows carry no Deposit/Balance split: balance-due.ts treats
				// them as paid in full online (Deposit = total, Balance = 0).
				depositAmount: (reservation as { depositAmount?: number }).depositAmount ?? null,
				balanceAmount: (reservation as { balanceAmount?: number }).balanceAmount ?? null,
				discountAmount: (reservation as { discountAmount?: number }).discountAmount ?? 0,
				giftCardAmount: 0,
				giftCardRefunded: 0,
				giftCardOwedOtherwise: 0,
				giftCardOwedUpTo: 0,
				givenOtherwise: [] as { amount: number; at: string }[],
				refusedClosed: [] as { amount: number; otherwise: boolean; at: string }[],
				giftCardDoorRedemptions: [],
				extrasAmount: 0,
				extras: [] as { extraId: string; nameFr: string; unit: 'per_person' | 'per_unit'; unitPrice: number; quantity: number }[],
				currency: reservation.currency,
				status: reservation.status,
				isComp: (reservation as { isComp?: boolean }).isComp ?? false,
				dietaryRequirements: (reservation as { dietaryRequirements?: string | null }).dietaryRequirements ?? null,
				dietaryConsentAt: null as string | null,
				erased: false,
				accessToken: reservation.accessToken,
				expiresAt: reservation.expiresAt,
				confirmedAt: reservation.confirmedAt,
				cancelledAt: reservation.cancelledAt,
				createdAt: reservation.createdAt,
				origin: ((reservation as { origin?: 'online' | 'staff' | 'walk_in' }).origin ?? 'online'),
				balanceSettledAt: null as string | null,
				balanceSettledAmount: 0,
				lastSettlement: { collected: 0, giftCard: 0 },
				giftCardPaidAtDoor: 0,
				balanceSettledByName: null as string | null,
				lastMovedAt: null as string | null,
				lastMovedByName: null as string | null,
				checkIns: [] as { id: string; guests: number; method: 'scan' | 'manual'; checkedInByName: string | null; checkedInAt: string; undoneAt: string | null; undoneByName: string | null }[],
				session: {
					name: adminSeatingTitle(session, { timeZone: event.timeZone }),
					eventName: adminEventTitle(event),
					startTime: session.startTime.toISOString(),
					endTime: session.endTime.toISOString(),
					event: {
						id: event.id,
						titleEn: event.titleEn,
						titleFr: (event as { titleFr?: string }).titleFr ?? event.titleEn,
						locationEn: event.locationEn,
						locationFr: (event as { locationFr?: string }).locationFr ?? null,
						timeZone: event.timeZone,
						venueNameEn: event.venueNameEn,
						streetAddressEn: event.streetAddressEn,
						cityEn: event.cityEn,
						countryEn: event.countryEn
					}
				},
				payment: {
					status: reservation.paymentStatus,
					amount: reservation.totalAmount,
					currency: reservation.currency,
					stripePaymentIntentId: 'pi_mock_' + reservation.id,
					receiptUrl: null,
					refundedAmount: reservation.paymentStatus === 'refunded' ? reservation.totalAmount : null
				}
			}
		};
	}

	// Database mode - use actual database
	const { getReservationById, canSendTicketAgain } = await import('#lib/server/services/reservations.ts');
	const { lastAuditEntry } = await import('#lib/server/services/audit-log.ts');
	const { tagsByEmail } = await import('#lib/server/services/guest-notes.ts');
	const { ticketWays } = await import('#lib/server/services/ticket-ways.ts');
	const { moveChoices } = await import('#lib/server/services/moves.ts');
	const { ANONYMISED_EMAIL } = await import('#lib/server/jobs/purge-personal-data.ts');

	if (!isUuid(params.id)) throw error(404, 'Cette réservation n’existe plus. Rechargez la page.');
	try {
		const reservation = await getReservationById(params.id);

		// The Extras chosen at booking (issue 068), with their total.
		const extras = await loadReservationExtras(params.id);

		// Arrivals (issue 023): the Check-in history and who settled the Balance.
		const { checkInHistory } = await import('#lib/server/services/check-ins.ts');
		const checkInsHistory = await checkInHistory(params.id);
		// Who settled the Balance and who last Moved it (issue 022), by name.
		const { users } = await import('#lib/server/db/schema.ts');
		const { db } = await import('#lib/server/db/index.ts');
		const { and, desc, eq } = await import('drizzle-orm');
		const nameOf = async (userId: string | null): Promise<string | null> => {
			if (!userId) return null;
			const [user] = await db
				.select({ name: sql<string>`first_name || ' ' || last_name` })
				.from(users)
				.where(eq(users.id, userId))
				.limit(1);
			return user?.name ?? null;
		};
		const balanceSettledByName = await nameOf(reservation.balanceSettledBy);
		const lastMovedByName = await nameOf(reservation.lastMovedBy);

		// Issue 066 : les cartes cadeau utilisées à la porte pour ce solde —
		// date, montant, code masqué.
		const { giftCardLedger, giftCards: giftCardsTable } = await import('#lib/server/db/schema.ts');
		const { maskGiftCardCode } = await import('#lib/utils/gift-card.ts');
		const doorRedemptions = await db
			.select({
				amount: giftCardLedger.amount,
				createdAt: giftCardLedger.createdAt,
				maskedCode: giftCardsTable.code
			})
			.from(giftCardLedger)
			.innerJoin(giftCardsTable, eq(giftCardLedger.giftCardId, giftCardsTable.id))
			.where(
				and(
					eq(giftCardLedger.reservationId, params.id),
				eq(giftCardLedger.reason, 'door')
				)
			)
			.orderBy(desc(giftCardLedger.createdAt));
		const giftCardDoorRedemptions = doorRedemptions.map(
			(row: { amount: number; createdAt: Date; maskedCode: string }) => ({
				amount: row.amount,
				createdAt: row.createdAt.toISOString(),
				maskedCode: maskGiftCardCode(row.maskedCode)
			})
		);

		// Issue 046: what « Modifier le nombre » quotes against — the seats
		// really free on the Seating and the Guests already arrived.
		const { eventSessions } = await import('#lib/server/db/schema.ts');
		const [seating] = await db
			.select({
				availableCapacity: eventSessions.availableCapacity,
				totalCapacity: eventSessions.totalCapacity
			})
			.from(eventSessions)
			.where(eq(eventSessions.id, reservation.eventSessionId));
		const checkedIn = checkInsHistory
			.filter((c) => c.undoneAt === null)
			.reduce((sum, c) => sum + c.guests, 0);
		const { depositPaid } = await import('#lib/server/services/deposit.ts');
		const { doorPlans } = await import('#lib/server/services/door-payments.ts');
		const { heldTotal } = await import('#lib/utils/deposit-refund.ts');
		const deposit = await depositPaid(db, params.id);

		const { refundOwed: findRefundOwed } = await import('#lib/server/services/money-alerts.ts');
		const alert = await findRefundOwed(params.id);
		const refundOwed: RefundOwed | null = alert && {
			kind: alert.kind,
			amount: alert.amount,
			detail: alert.detail,
			stripeSays: alert.stripeSays ?? null,
			guestWasTold: alert.guestWasTold ?? false,
			unanswered: alert.unanswered ?? false,
			upTo: alert.refusedUpTo ?? null,
		};
		const giftCardPaidAtDoor = doorRedemptions.reduce((paid: number, row: { amount: number }) => paid - row.amount, 0);

		// The cancel screen's pre-fill from the Event's Refund Policy (issue 028).
		let cancellation: CancellationPreFill | null = null;
		if (isCancellable(reservation.status)) {
			const { getCancellationQuote } = await import('#lib/server/services/cancellation.ts');
			const quote = await getCancellationQuote(params.id);
			cancellation = {
				refundable: quote.refundable,
				policyType: quote.policyType,
				policyTextFr: quote.policyTextFr,
				suggestedAmount: quote.suggestedAmount,
				suggestedReasonFr: quote.suggestedReasonFr,
				germinalAmount: quote.germinalAmount,
				germinalReasonFr: quote.germinalReasonFr,
			};
		}

		// The client behind this Reservation: the address is what names them.
		const email = normaliseEmail(reservation.guestEmail);
		const client = email === ANONYMISED_EMAIL ? null : email;
		const tags = client ? ((await tagsByEmail([client])).get(client) ?? []) : [];
		const lastSent = await lastAuditEntry(TICKET_SENT, params.id);

		return {
			cancellation,
			refundOwed,
			tags,
			guestKey: guestKeyFromEmail(client),
			ticket: {
				resendable: canSendTicketAgain(reservation),
				ways: ticketWays(reservation),
				lastSent: lastSent && { at: lastSent.at.toISOString(), by: lastSent.by },
			},
			// The other times of the meal; null when « Déplacer » has nothing to offer.
			move: await moveChoices(reservation),
			extraChoices: await loadReservationExtraChoices(params.id, reservation.eventSession.event.id),
			party: {
				depositPaid: heldTotal(deposit.held),
				depositHeld: deposit.held,
				guestReach: guestReach(reservation),
				doorCredit: (await doorPlans(db, [params.id])).get(params.id)?.credit ?? null,
				checkedIn,
				availableCapacity: seating?.availableCapacity ?? null,
				totalCapacity: seating?.totalCapacity ?? null,
				// Issue 047: for the over-paid refund suggestion.
				refundPolicy: refundPolicyOf(reservation.eventSession.event),
				seatingStart: reservation.eventSession.startTime.toISOString()
			},
			reservation: {
				id: reservation.id,
				guestName: shownGuestName(reservation.guestName),
				...namePartsOf({ firstName: reservation.guestFirstName, lastName: reservation.guestLastName, fullName: reservation.guestName }),
				guestEmail: reservation.guestEmail,
				guestPhone: reservation.guestPhone,
				quantity: reservation.quantity,
				totalAmount: reservation.totalAmount,
				depositAmount: reservation.depositAmount,
				balanceAmount: reservation.balanceAmount,
				discountAmount: reservation.discountAmount,
				// Issue 065: the share of the Deposit a gift card paid.
				giftCardAmount: reservation.giftCardAmount,
				giftCardRefunded: deposit.giftCardRefunded,
				giftCardOwedOtherwise: deposit.owedOtherwise,
				giftCardOwedUpTo: deposit.owedOtherwiseEver,
				givenOtherwise: deposit.givenOtherwise.map(({ amount, at }) => ({ amount, at: at.toISOString() })),
				refusedClosed: deposit.refusedClosed.map((closed) => ({ ...closed, at: closed.at.toISOString() })),
				// Issue 066: gift cards redeemed at the door for the Balance.
				giftCardDoorRedemptions,
				// The Extras chosen at booking (issue 068), and their share of
				// the total — the party-size quote scales only the meal.
				extrasAmount: extrasTotalOf(extras),
				extras: extras.map((extra) => ({
					extraId: extra.eventExtraId,
					nameFr: extra.nameFr,
					unit: extra.unit,
					unitPrice: extra.unitPrice,
					quantity: extra.quantity
				})),
				currency: reservation.currency,
				status: reservation.status,
				isComp: reservation.isComp,
				// Dietary Requirements (issue 041): Admins only, with the consent instant.
				dietaryRequirements: reservation.dietaryRequirements,
				dietaryConsentAt: reservation.dietaryConsentAt?.toISOString() ?? null,
				// Who booked has been erased: a year after the Seating, or when they asked.
				erased: email === ANONYMISED_EMAIL,
				accessToken: reservation.accessToken,
				expiresAt: reservation.expiresAt.toISOString(),
				confirmedAt: reservation.confirmedAt?.toISOString(),
				cancelledAt: reservation.cancelledAt?.toISOString(),
				createdAt: reservation.createdAt.toISOString(),
				origin: reservation.origin,
				balanceSettledAt: reservation.balanceSettledAt?.toISOString() ?? null,
				balanceSettledAmount: reservation.balanceSettledAmount,
				giftCardPaidAtDoor,
				// What undoing the settlement would put back.
				lastSettlement: {
					collected: reservation.balanceSettledAmount - reservation.balanceKeptAmount,
					giftCard: Math.max(0, giftCardPaidAtDoor - reservation.balanceKeptGiftCardAmount)
				},
				balanceSettledByName,
				lastMovedAt: reservation.lastMovedAt?.toISOString() ?? null,
				lastMovedByName,
				checkIns: checkInsHistory.map((c) => ({
					id: c.id,
					guests: c.guests,
					method: c.method,
					checkedInByName: c.checkedInByName,
					checkedInAt: c.checkedInAt.toISOString(),
					undoneAt: c.undoneAt?.toISOString() ?? null,
					undoneByName: c.undoneByName
				})),
				session: {
					name: adminSeatingTitle(reservation.eventSession, { timeZone: reservation.eventSession.event.timeZone }),
					eventName: adminEventTitle(reservation.eventSession.event),
					startTime: reservation.eventSession.startTime.toISOString(),
					endTime: reservation.eventSession.endTime.toISOString(),
					event: reservation.eventSession.event
				},
				payment: reservation.payment ? {
					status: reservation.payment.status,
					amount: reservation.payment.amount,
					currency: reservation.payment.currency,
					stripePaymentIntentId: reservation.payment.stripePaymentIntentId,
					receiptUrl: reservation.payment.receiptUrl,
					refundedAmount: reservation.payment.refundedAmount
				} : null
			}
		};
	} catch (err) {
		// Any other failure is one: the page must not say that the Reservation does not exist.
		if (err instanceof Error && err.message === 'Reservation not found') throw error(404, 'Cette réservation n’existe plus. Rechargez la page.');
		throw err;
	}
};

export const actions: Actions = {
	/**
	 * Cancel with the refund confirmed on the cancel screen (issue 028):
	 * `cancelledBy` = guest (the amount the Admin confirmed, pre-filled from
	 * the Refund Policy) or germinal (the whole refundable Deposit, whatever
	 * the amount sent). The amount is in major units ("12.50"); 0 cancels
	 * without refunding.
	 */
	cancel: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const cancelledBy = formData.get('cancelledBy') === 'germinal' ? 'germinal' : 'guest';
		const amountRaw = formData.get('amount');

		let amount: number | undefined;
		if (cancelledBy === 'guest') {
			const { AMOUNT_REFUSAL, parseAmountInput } = await import('#lib/utils/currency.ts');
			const parsed = parseAmountInput(amountRaw);
			if ('error' in parsed) {
				return fail(400, {
					error:
						parsed.error === 'blank'
							? 'Indiquez le montant à rembourser (0 pour aucun remboursement)'
							: AMOUNT_REFUSAL
				});
			}
			amount = parsed.cents;
		}

		if (env.USE_MOCK_DATA) {
			// Mock mode - just return success
			return { success: true, message: 'Réservation annulée (données fictives)' };
		}

		try {
			const { cancelWithRefund } = await import('#lib/server/services/cancellation.ts');
			const result = await cancelWithRefund(params.id, { cancelledBy, amount, actorId: locals.user!.id });

			const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
			await recordAuditLog({
				adminId: locals.user!.id,
				action: 'reservation.cancel',
				entityType: 'reservation',
				entityId: params.id,
				metadata: {
					cancelledBy: result.cancelledBy,
					suggestedAmount: result.suggestedAmount,
					appliedAmount: result.appliedAmount,
					...(result.owedOtherwise > 0 ? { owedOtherwise: result.owedOtherwise } : {}),
					...(result.missing ? { missing: result.missing.amount } : {}),
					refundable: result.refundable,
				},
			});

			const { cancelledFr } = await import('#lib/utils/deposit-refund.ts');
			return { success: true, message: cancelledFr(result, 'admin'), unfinished: result.missing !== null };
		} catch (err) {
			const { CancellationError } = await import('#lib/server/services/cancellation.ts');
			if (err instanceof CancellationError) return fail(400, { error: err.message });
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Admin cancellation failed');
			return fail(400, { error: 'Échec de l’annulation de la réservation' });
		}
	},

	/**
	 * Give money back for a Reservation that stays as it is: still confirmed,
	 * already cancelled, or expired. The amount is in major units; what the
	 * panel showed comes with it, so that it is never given back twice.
	 */
	refund: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const { AMOUNT_REFUSAL, parseAmountInput } = await import('#lib/utils/currency.ts');
		const parsed = parseAmountInput(formData.get('amount'));
		if ('error' in parsed) {
			return fail(400, { error: parsed.error === 'blank' ? 'Indiquez le montant à rembourser.' : AMOUNT_REFUSAL });
		}
		const { refundWithoutCancelling, REFUNDABLE_STATUSES } = await import('#lib/server/services/refunds.ts');
		const refundableShown = Number(formData.get('refundableShown') || NaN);
		const statusShown = REFUNDABLE_STATUSES.find((status) => status === formData.get('statusShown'));
		if (!Number.isInteger(refundableShown) || !statusShown) {
			return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la avant de rembourser.' });
		}

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Remboursement fait (données fictives)' };
		}

		try {
			const result = await refundWithoutCancelling({
				reservationId: params.id,
				amount: parsed.cents,
				refundableShown,
				statusShown,
				actorId: locals.user!.id,
				reader: 'admin',
			});
			if (result.ok) return { success: true, message: result.message };
			return fail(422, { error: result.error, refundable: result.refundable, missing: result.missing });
		} catch (err) {
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Admin refund failed');
			return fail(500, { error: 'Le remboursement n’a pas abouti. Réessayez avec le même montant : il ne partira pas deux fois.' });
		}
	},

	/** « C’est rendu » on a refused refund: given by another means, or nothing left to give. */
	closeRefused: async ({ params, request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const { CLOSINGS, closeRefusedRefund } = await import('#lib/server/services/refund-failure.ts');
		const how = CLOSINGS.find((closing) => closing === formData.get('how'));
		if (!how) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });
		const upTo = Number(formData.get('upTo') || NaN);
		const result = await closeRefusedRefund({ reservationId: params.id, upTo, how, actorId: locals.user!.id });
		return result.ok ? { message: result.message } : fail(400, { error: result.error });
	},

	/** « C’est rendu »: what a gift card could not take was given back by hand. */
	givenOtherwise: async ({ params, request, locals }) => {
		requireAdmin(locals);
		const upTo = Number((await request.formData()).get('upTo') || NaN);
		const { recordGivenOtherwise } = await import('#lib/server/services/deposit.ts');
		const result = await recordGivenOtherwise({ reservationId: params.id, upTo, actorId: locals.user!.id });
		return result.ok ? { message: result.message } : fail(400, { error: result.error });
	},

	/**
	 * Correct who the Guest is. The form sends what its page showed beside what was typed, so
	 * that only what this Admin changed is written.
	 */
	correct: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const read = (name: string) => String(formData.get(name) ?? '');
		const fields = (prefix: string) => ({
			firstName: read(`${prefix}firstName`),
			lastName: read(`${prefix}lastName`),
			email: read(`${prefix}email`),
			phone: read(`${prefix}phone`),
			dietary: read(`${prefix}dietary`),
		});
		if (!isUuid(params.id) || !formData.has('shown_firstName')) {
			return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });
		}

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Informations enregistrées.', emailChanged: false, email: null };
		}

		const { correctGuestDetails } = await import('#lib/server/services/guest-details.ts');
		const result = await correctGuestDetails({
			reservationId: params.id,
			actorId: locals.user!.id,
			shown: fields('shown_'),
			typed: fields(''),
			consent: formData.has('dietaryConsent'),
		});
		if (!result.ok) return fail(400, { error: result.error, field: result.field });
		return {
			success: true,
			message: 'Informations enregistrées.',
			emailChanged: result.changed.includes('email'),
			email: result.email,
		};
	},

	/** « Renvoyer le billet »: noted in the Journal when something left. */
	reminder: async ({ params, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			// Mock mode - just return success
			return { success: true, message: 'Billet envoyé (données fictives)' };
		}
		if (!isUuid(params.id)) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });

		const { sendReservationReminder, TicketNotSentError } = await import('#lib/server/services/reservations.ts');
		try {
			const sent = await sendReservationReminder(params.id);
			const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
			await recordAuditLog({
				adminId: locals.user!.id,
				action: TICKET_SENT,
				entityType: 'reservation',
				entityId: params.id,
				metadata: { ways: [sent.email && 'email', sent.sms && 'sms'].filter(Boolean) },
			});
			const { spokenPhone } = await import('#lib/utils/phone.ts');
			const message = sent.email ? `Billet envoyé à ${sent.email}` : `Billet envoyé par SMS au ${spokenPhone(sent.sms!)}`;
			return { success: true, message: sent.textFailed ? `${message}. Le SMS n’est pas parti.` : message };
		} catch (err) {
			if (err instanceof TicketNotSentError) return fail(400, { error: err.message });
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Sending a Ticket again failed');
			return fail(500, { error: 'Le billet n’est pas parti.' });
		}
	},

	/**
	 * « Déplacer »: to another time of the same meal. `fromSeatingId` is the time the page
	 * showed as the present one, so that a Guest moved meanwhile is not moved again.
	 */
	move: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const fromSeatingId = String(formData.get('fromSeatingId') ?? '');
		const toSeatingId = String(formData.get('toSeatingId') ?? '');
		const refused = (error: string) => fail(400, { error, field: 'toSeatingId' });
		if (!toSeatingId) return refused('Choisissez un horaire.');
		if (![params.id, fromSeatingId, toSeatingId].every(isUuid)) {
			return refused('Cette page n’est plus à jour. Rechargez-la.');
		}

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Réservation déplacée (données fictives)', email: null, seatsLeft: null };
		}

		try {
			const { moveReservationAsAdmin } = await import('#lib/server/services/moves.ts');
			const result = await moveReservationAsAdmin({
				reservationId: params.id,
				fromSeatingId,
				toSeatingId,
				actorId: locals.user!.id,
			});
			if (!result.ok) return refused(result.error);
			// The places as they are now, which may not be what the panel showed.
			const exceeded = result.seatsLeft !== null && result.seatsLeft < 0;
			const message = [
				`On attend ${result.guestName} à ${result.hour}.`,
				exceeded && `${placesLeftFr(result.seatsLeft)}.`,
				result.email === 'failed' && 'L’email n’est pas parti.',
			].filter(Boolean).join(' ');
			return { success: true, message, email: result.email, seatsLeft: result.seatsLeft };
		} catch (err) {
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Admin move failed');
			return fail(500, { error: 'La réservation n’a pas pu être déplacée. Réessayez dans un instant.' });
		}
	},

	/**
	 * Change the number of Guests (issue 046): the quote (lib/utils/
	 * party-size) is applied by the party-size service in one transaction;
	 * the amount sent is the new number of Guests, an integer ≥ 1.
	 */
	changeGuests: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const quantity = Number(formData.get('quantity'));
		if (!Number.isInteger(quantity) || quantity < 1) {
			return fail(400, { error: 'Nombre de personnes invalide.' });
		}

		// The refund of the over-paid amount (issue 047), in euros in the
		// dialog, cents on the server — blank or 0 means no refund.
		const refundRaw = formData.get('refundAmount');
		let refundAmount: number | undefined;
		{
			const { AMOUNT_REFUSAL, parseAmountInput } = await import('#lib/utils/currency.ts');
			const parsed = parseAmountInput(refundRaw);
			if ('error' in parsed) {
				if (parsed.error !== 'blank') {
					return fail(400, { error: AMOUNT_REFUSAL });
				}
			} else {
				refundAmount = parsed.cents;
			}
		}

		if (env.USE_MOCK_DATA) {
			return { success: true, message: `Nombre modifié : ${quantity} personnes (données fictives)` };
		}

		try {
			const { changeGuests } = await import('#lib/server/services/party-size.ts');
			const result = await changeGuests({
				reservationId: params.id,
				quantity,
				refundAmount,
				actorId: locals.user!.id,
			});
			if (!result.ok) {
				return fail(400, { error: result.error });
			}
			const { partySizeChangedFr } = await import('#lib/utils/party-size.ts');
			return { success: true, message: partySizeChangedFr(result, 'admin'), unfinished: result.missing !== null };
		} catch (err) {
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Admin party-size change failed');
			return fail(400, { error: 'Échec de la modification du nombre de personnes' });
		}
	},

	/**
	 * Change the quantities of the Extras (issue 068): re-prices the Balance
	 * only (the Deposit paid online never changes), with the stock re-checked.
	 * `extra_<eventExtraId>` is the new quantity, `shown_…` and `expected_…`
	 * what was on screen. No price comes from the form.
	 */
	changeExtras: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		/** A whole number, or NaN: a blank field is not 0, which would take the Extra off. */
		const whole = (name: string) => {
			const value = String(formData.get(name) ?? '').trim();
			return /^\d+$/.test(value) ? Number(value) : NaN;
		};
		const stale = () => fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });
		const quantities: { extraId: string; quantity: number; shown: number }[] = [];
		for (const key of formData.keys()) {
			if (!key.startsWith('extra_')) continue;
			const extraId = key.slice('extra_'.length);
			const quantity = whole(key);
			if (!isUuid(extraId) || Number.isNaN(quantity)) return fail(400, { error: 'Quantité de supplément invalide.' });
			const shown = whole(`shown_${extraId}`);
			if (Number.isNaN(shown)) return stale();
			quantities.push({ extraId, quantity, shown });
		}
		const expected = {
			total: whole('expected_total'),
			toCollect: whole('expected_collect'),
			giftCardCredit: whole('expected_gift'),
			toGiveBack: whole('expected_back'),
		};
		if (Object.values(expected).some(Number.isNaN)) return stale();

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Suppléments modifiés (données fictives)' };
		}

		try {
			const { changeReservationExtras } = await import('#lib/server/services/event-extras.ts');
			const result = await changeReservationExtras({
				reservationId: params.id,
				quantities,
				expected,
				actorId: locals.user!.id,
			});
			if (!result.ok) return fail(400, { error: result.error });
			const { describeBalanceRevisionFr } = await import('#lib/utils/balance-due.ts');
			return {
				success: true,
				message: `Suppléments modifiés. ${describeBalanceRevisionFr(result.onSite, result.currency)}`,
			};
		} catch (err) {
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Admin extras change failed');
			return fail(400, { error: 'Échec de la modification des suppléments' });
		}
	},

	/**
	 * Mark the Balance as settled (issue 044): records who and when, like
	 * the Staff portal's action, so the balance_unsettled alert clears.
	 */
	settleBalance: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const amountShown = Number((await request.formData()).get('amount') || NaN);
		if (!Number.isInteger(amountShown)) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Solde réglé (données fictives)' };
		}

		try {
			const { settleBalanceAsAdmin } = await import('#lib/server/services/balance.ts');
			const result = await settleBalanceAsAdmin({
				reservationId: params.id,
				actorId: locals.user!.id,
				amountShown
			});
			if (!result.ok) {
				return fail(400, { error: result.error });
			}
			return { success: true, message: 'Solde marqué réglé' };
		} catch (err) {
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Admin balance settlement failed');
			return fail(400, { error: 'Échec du règlement du solde' });
		}
	},

	/** « Annuler » a settlement, whenever it was made. */
	undoSettleBalance: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const settledAt = new Date(String((await request.formData()).get('settledAt') ?? ''));
		if (Number.isNaN(settledAt.getTime())) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Règlement annulé (données fictives)' };
		}

		try {
			const { undoSettleBalanceAsAdmin } = await import('#lib/server/services/balance.ts');
			const result = await undoSettleBalanceAsAdmin({ reservationId: params.id, settledAt, actorId: locals.user!.id });
			if (result.ok) return { success: true, message: 'Le règlement du solde est annulé.' };
			return fail(400, { error: result.error, outdated: 'outdated' in result });
		} catch (err) {
			const { logger } = await import('#lib/server/logger.ts');
			logger.error({ err, reservationId: params.id }, 'Undoing a balance settlement failed');
			return fail(500, { error: 'Le règlement n’a pas pu être annulé. Réessayez dans un instant.' });
		}
	},
};

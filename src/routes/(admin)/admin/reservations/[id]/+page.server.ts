import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, MOCK_RESERVATIONS } from '#lib/mock-data.ts';
import { error, fail, redirect } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { PageServerLoad, Actions } from './$types';
import { seatingTitlesWithFallback } from '#lib/utils/seating-title.ts';
import { sql } from 'drizzle-orm';
import { cancellationPreFill, refundableAmount, type CancellationPreFill } from '#lib/utils/cancellation-refund.ts';
import { EMPTY_MANUAL_REFUND_POLICY, refundPolicyOf } from '#lib/utils/refund-policy.ts';
import { extrasTotalOf, loadReservationExtras } from '#lib/server/services/event-extras.ts';
import type { DepositHeld } from '#lib/utils/deposit-refund.ts';
import { isUuid } from '#lib/utils/uuid.ts';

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
			throw error(404, 'Reservation not found');
		}

		// Find the session from MOCK_SESSIONS
		const session = MOCK_SESSIONS.find(s => s.id === reservation.eventSessionId);

		if (!session) {
			throw error(404, 'Session not found');
		}

		// Find the event from MOCK_EVENTS
		const event = MOCK_EVENTS.find(e => e.id === session.eventId);

		if (!event) {
			throw error(404, 'Event not found');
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
			party: {
				depositPaid: refundableAmount(mockPayment),
				depositHeld: { giftCard: 0, bankCard: refundableAmount(mockPayment), lost: 0, giftCardRefusal: null } as DepositHeld,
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
				guestName: reservation.guestName,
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
				giftCardDoorRedemptions: [],
				extrasAmount: 0,
				extras: [] as { extraId: string; nameFr: string; unit: 'per_person' | 'per_unit'; unitPrice: number; quantity: number }[],
				currency: reservation.currency,
				status: reservation.status,
				isComp: (reservation as { isComp?: boolean }).isComp ?? false,
				dietaryRequirements: (reservation as { dietaryRequirements?: string | null }).dietaryRequirements ?? null,
				dietaryConsentAt: null as string | null,
				accessToken: reservation.accessToken,
				expiresAt: reservation.expiresAt,
				confirmedAt: reservation.confirmedAt,
				cancelledAt: reservation.cancelledAt,
				createdAt: reservation.createdAt,
				origin: ((reservation as { origin?: 'online' | 'staff' | 'walk_in' }).origin ?? 'online'),
				balanceSettledAt: null as string | null,
				balanceSettledAmount: 0,
				giftCardPaidAtDoor: 0,
				balanceSettledByName: null as string | null,
				lastMovedAt: null as string | null,
				lastMovedByName: null as string | null,
				checkIns: [] as { id: string; guests: number; method: 'scan' | 'manual'; checkedInByName: string | null; checkedInAt: string; undoneAt: string | null; undoneByName: string | null }[],
				session: {
					titleEn: (session as any).titleEn || session.title,
					titleFr: (session as any).titleFr || session.title,
					startTime: session.startTime.toISOString(),
					endTime: session.endTime.toISOString(),
					event: {
						id: event.id,
						titleEn: event.titleEn,
						titleFr: (event as { titleFr?: string }).titleFr ?? event.titleEn,
						locationEn: event.locationEn,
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
	const { getReservationById } = await import('#lib/server/services/reservations.ts');

	if (!isUuid(params.id)) throw error(404, 'Reservation not found');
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
		const { heldTotal } = await import('#lib/utils/deposit-refund.ts');
		const deposit = await depositPaid(db, params.id);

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

		return {
			cancellation,
			party: {
				depositPaid: heldTotal(deposit.held),
				depositHeld: deposit.held,
				checkedIn,
				availableCapacity: seating?.availableCapacity ?? null,
				totalCapacity: seating?.totalCapacity ?? null,
				// Issue 047: for the over-paid refund suggestion.
				refundPolicy: refundPolicyOf(reservation.eventSession.event),
				seatingStart: reservation.eventSession.startTime.toISOString()
			},
			reservation: {
				id: reservation.id,
				guestName: reservation.guestName,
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
				accessToken: reservation.accessToken,
				expiresAt: reservation.expiresAt.toISOString(),
				confirmedAt: reservation.confirmedAt?.toISOString(),
				cancelledAt: reservation.cancelledAt?.toISOString(),
				createdAt: reservation.createdAt.toISOString(),
				origin: reservation.origin,
				balanceSettledAt: reservation.balanceSettledAt?.toISOString() ?? null,
				balanceSettledAmount: reservation.balanceSettledAmount,
				giftCardPaidAtDoor: doorRedemptions.reduce(
					(paid: number, row: { amount: number }) => paid - row.amount,
					0
				),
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
					...seatingTitlesWithFallback(reservation.eventSession, { timeZone: reservation.eventSession.event.timeZone }),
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
		if (err instanceof Error && err.message === 'Reservation not found') throw error(404, 'Reservation not found');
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

	refund: async ({ params, request, locals }) => {
		requireAdmin(locals);

		// Optional partial refund amount, submitted as major currency units
		// (e.g. "25.00") and converted to cents. Omitted/blank means "refund
		// the full remaining balance" — the existing full-refund behavior.
		const formData = await request.formData();
		const amountRaw = formData.get('amount');

		let amount: number | undefined;
		if (typeof amountRaw === 'string' && amountRaw.trim() !== '') {
			const { AMOUNT_REFUSAL, parseAmountInput } = await import('#lib/utils/currency.ts');
			const parsed = parseAmountInput(amountRaw);
			if ('error' in parsed) {
				return fail(400, { error: AMOUNT_REFUSAL });
			}
			amount = parsed.cents;
			if (!Number.isFinite(amount) || amount <= 0) {
				return fail(400, { error: 'Refund amount must be greater than zero' });
			}
		}

		if (env.USE_MOCK_DATA) {
			// Mock mode - just return success
			return { success: true, message: 'Refund processed (mock)' };
		}

		try {
			const { processRefund } = await import('#lib/server/services/reservations.ts');
			const { refund, cancelledNow } = await processRefund(params.id, amount, { actorId: locals.user!.id });

			const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
			// What is to be given back otherwise, and what Stripe did not give, have their own line already.
			if (refund.amount > 0) {
				await recordAuditLog({
					adminId: locals.user!.id,
					action: 'reservation.refund',
					entityType: 'reservation',
					entityId: params.id,
					metadata: {
						amount: refund.amount,
						...(refund.giftCardAmount > 0 ? { giftCardAmount: refund.giftCardAmount } : {}),
					},
				});
			}

			if (refund.missing) {
				const { cancelledFr, missingRefundFr, owedOtherwiseFr } = await import('#lib/utils/deposit-refund.ts');
				if (cancelledNow) {
					return { success: true, message: cancelledFr({ ...refund, appliedAmount: refund.amount }, 'admin'), unfinished: true };
				}
				const { formatCurrency } = await import('#lib/utils/currency.ts');
				const said = [
					...(refund.amount > 0 ? [`${formatCurrency(refund.amount, refund.currency, 'fr-FR')} remboursés.`] : []),
					...(refund.owedOtherwise > 0 ? [owedOtherwiseFr(refund.giftCardRefusal, refund.owedOtherwise, refund.currency)] : []),
					missingRefundFr(refund.missing, refund.currency, 'admin'),
				].join(' ');
				// With a part given back, what is left on the page has changed.
				return refund.amount + refund.owedOtherwise > 0
					? { success: true, message: said, unfinished: true }
					: fail(400, { error: said });
			}

			if (refund.owedOtherwise > 0) {
				const { formatCurrency } = await import('#lib/utils/currency.ts');
				const { owedOtherwiseFr } = await import('#lib/utils/deposit-refund.ts');
				const given = refund.amount > 0 ? `${formatCurrency(refund.amount, refund.currency, 'fr-FR')} remboursés. ` : '';
				return { success: true, message: given + owedOtherwiseFr(refund.giftCardRefusal, refund.owedOtherwise, refund.currency) };
			}

			return {
				success: true,
				message: amount
					? `Partial refund of ${(amount / 100).toFixed(2)} processed successfully`
					: 'Refund processed successfully'
			};
		} catch (err) {
			return fail(400, { error: err instanceof Error ? err.message : 'Failed to process refund' });
		}
	},

	/** « C’est rendu »: what a gift card could not take was given back by hand. */
	givenOtherwise: async ({ params, request, locals }) => {
		requireAdmin(locals);
		const upTo = Number((await request.formData()).get('upTo') || NaN);
		const { recordGivenOtherwise } = await import('#lib/server/services/deposit.ts');
		const result = await recordGivenOtherwise({ reservationId: params.id, upTo, actorId: locals.user!.id });
		return result.ok ? { message: result.message } : fail(400, { error: result.error });
	},

	reminder: async ({ params, request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			// Mock mode - just return success
			return { success: true, message: 'Reminder sent (mock)' };
		}

		try {
			const { sendReservationReminder } = await import('#lib/server/services/reservations.ts');
			await sendReservationReminder(params.id);
			return { success: true, message: 'Reminder sent successfully' };
		} catch (err) {
			return fail(400, { error: err instanceof Error ? err.message : 'Failed to send reminder' });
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
	 * Change the quantities of the booked Extras (issue 068): re-prices the
	 * Balance only (the Deposit paid online never changes), with the stock
	 * re-checked. Each field is `extra_<eventExtraId>` = the new quantity.
	 */
	changeExtras: async ({ params, request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const quantities: { extraId: string; quantity: number }[] = [];
		for (const [key, value] of formData.entries()) {
			if (!key.startsWith('extra_') || typeof value !== 'string') continue;
			const quantity = Number(value);
			if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
				return fail(400, { error: 'Quantité de supplément invalide (0 à 20).' });
			}
			quantities.push({ extraId: key.slice('extra_'.length), quantity });
		}

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Suppléments modifiés (données fictives)' };
		}

		try {
			const { changeReservationExtras } = await import('#lib/server/services/event-extras.ts');
			const result = await changeReservationExtras({
				reservationId: params.id,
				quantities,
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
	settleBalance: async ({ params, locals }) => {
		requireAdmin(locals);

		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Solde réglé (données fictives)' };
		}

		try {
			const { settleBalanceAsAdmin } = await import('#lib/server/services/balance.ts');
			const result = await settleBalanceAsAdmin({
				reservationId: params.id,
				actorId: locals.user!.id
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
};

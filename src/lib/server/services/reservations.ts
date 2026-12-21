import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { db } from '../db';
import { logger } from '#lib/server/logger.ts';
import { incrementReservationCounter } from '../metrics';
import { eventSessions, reservations, payments, reservationExtras } from '../db/schema';
import { eq, and, sql, lt } from 'drizzle-orm';
import { generateAccessToken } from '#lib/utils/tokens.ts';
import { createCheckoutSession } from './stripe';
import { events } from '../db/schema';
import { env } from '../env';
import type { CreateReservationInput, CreateCompReservationInput, Reservation, ReservationWithDetails } from '#lib/types/reservations.ts';
import { validatePromoCode, incrementRedemption } from './promo-codes';
import { FULL_PAYMENT_DEPOSIT, depositRuleOf, priceReservation, type PromoDiscount } from '#lib/utils/pricing.ts';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import { getSeatingPrice } from './service-pricing';
import { loadSeatingAccess } from './event-access';
import { ANONYMOUS, seatingBooking, type BookingRefusal } from '#lib/utils/event-access.ts';
import { dietaryAnswerOf, needsDietaryConsent } from '#lib/utils/dietary-requirements.ts';
import { subscribeFromReservation } from './subscribers';
import { cancelReservationTransition, expireReservationOnHoldTimeout } from './reservation-transitions';
import { notifyGuestOfCancellation, notifyWaitlistOfFreedSeats, applyRefundWithGiftCard } from './cancellation-effects';
import { creditableGiftCardShare, findUsableGiftCard, redeemGiftCard, type GiftCardUnusableReason } from './gift-cards';
import { resolveBookingExtras, type ReservationExtraSnapshot } from './event-extras';
import { splitDeposit } from '#lib/utils/gift-card.ts';
import { nameColumns } from '#lib/utils/person-name.ts';

/** A Reservation's Guest name columns: first and last name, and the full
 * name the previous app version still reads (guest_name). */
function guestNameColumns(input: { firstName?: string | null; lastName?: string | null; name?: string | null }) {
	const n = nameColumns(input);
	return { guestFirstName: n.firstName, guestLastName: n.lastName, guestName: n.fullName };
}

const BOOKING_REFUSAL_MESSAGES: Record<BookingRefusal, string> = {
	'event-not-published': 'Session not found or not published',
	'seating-unpublished': 'Session not found or not published',
	'not-priced': 'Seating has no price yet',
	started: 'Cannot book tickets for a session that has already started',
	'not-open': 'Bookings for this session are not open yet',
	closed: 'Bookings for this session are closed',
	full: 'Not enough tickets available',
};

/** Thrown when Event access refuses to book a Seating; `reason` says why. */
export class SeatingNotBookableError extends Error {
	constructor(
		public readonly reason: BookingRefusal,
		/** When bookings open, for a `not-open` refusal (Booking Window, 035). */
		public readonly opensAt: Date | null = null
	) {
		super(BOOKING_REFUSAL_MESSAGES[reason]);
		this.name = 'SeatingNotBookableError';
	}
}

/** Thrown when a Guest fills in Dietary Requirements (issue 041) without
 * consenting: health data is never stored without explicit consent. */
export class DietaryConsentRequiredError extends Error {
	constructor() {
		super('Consent is required to share dietary requirements');
		this.name = 'DietaryConsentRequiredError';
	}
}

/**
 * Thrown when a booking's gift card cannot pay (issue 065); `reason` says
 * why, and the API endpoint turns it into a message the Guest reads.
 */
export class GiftCardUnusableError extends Error {
	constructor(public readonly reason: GiftCardUnusableReason | 'currency') {
		super(`Gift card unusable: ${reason}`);
		this.name = 'GiftCardUnusableError';
	}
}

/** Thrown when a Seating's Service has no price yet: it cannot be booked. */
export class SeatingNotPricedError extends SeatingNotBookableError {
	constructor() {
		super('not-priced');
		this.name = 'SeatingNotPricedError';
	}
}

/**
 * Atomically decrement a locked Seating's available capacity. The UPDATE
 * re-checks the capacity, so it can never go negative. A Seating without a
 * limit (ADR 0009) keeps NULL: `NULL - quantity` is NULL.
 */
async function decrementSessionCapacity(tx: typeof db, sessionId: string, quantity: number) {
	const [updatedSession] = await tx
		.update(eventSessions)
		.set({
			availableCapacity: sql`${eventSessions.availableCapacity} - ${quantity}`,
			updatedAt: new Date(),
		})
		.where(and(
			eq(eventSessions.id, sessionId),
			sql`(${eventSessions.availableCapacity} IS NULL OR ${eventSessions.availableCapacity} >= ${quantity})` // Double-check in UPDATE
		))
		.returning();

	if (!updatedSession) {
		throw new Error('Failed to reserve tickets (race condition)');
	}
}

/**
 * Lock a Seating a Guest is booking and decrement its capacity, once Event
 * access (issue 030) agrees it can be booked — re-checked here, inside the
 * locking transaction, walking Seating → Service → Day → Event, so a Seating
 * of an unpublished Event, an unpublished or unpriced Seating, a started or
 * a full one, or one outside its Booking Window (035) is refused even with
 * valid ids. Returns the Seating and the
 * price it is booked at.
 *
 * Must be called from within a `db.transaction`.
 */
async function lockAndDecrementBookableSeating(tx: typeof db, sessionId: string, quantity: number) {
	const found = await loadSeatingAccess(tx, sessionId, { lock: true });
	if (!found) {
		throw new SeatingNotBookableError('seating-unpublished');
	}

	// Booking is never wider for an Admin than for anyone (the Admin
	// preview of a Draft has booking disabled), so it is decided for the
	// anonymous viewer.
	const decision = seatingBooking({
		event: found.event,
		seating: found.access,
		viewer: ANONYMOUS,
		now: new Date(),
		seats: quantity,
	});
	if (!decision.bookable) {
		throw decision.reason === 'not-priced'
			? new SeatingNotPricedError()
			: new SeatingNotBookableError(decision.reason, decision.reason === 'not-open' ? decision.opensAt : null);
	}

	await decrementSessionCapacity(tx, sessionId, quantity);
	return { session: found.seating, price: found.price! };
}

/**
 * Lock a Session row and decrement its available capacity without ever
 * refusing a full or started Seating: a party that turns up without
 * booking (issue 020) is seated anyway. The counter is floored at 0
 * because the database check on it stays; a Seating without a limit
 * (ADR 0009) keeps NULL.
 *
 * Must be called from within a `db.transaction`.
 */
export async function lockAndDecrementSeatingAllowingOverflow(
	tx: typeof db,
	sessionId: string,
	quantity: number
) {
	const [session] = await tx
		.select()
		.from(eventSessions)
		.where(eq(eventSessions.id, sessionId))
		.for('update');

	if (!session) {
		throw new Error('Session not found');
	}

	await tx
		.update(eventSessions)
		.set({
			availableCapacity: sql`case
				when ${eventSessions.availableCapacity} is null then null
				else greatest(${eventSessions.availableCapacity} - ${quantity}, 0)
			end`,
			updatedAt: new Date(),
		})
		.where(eq(eventSessions.id, sessionId));

	return session;
}

/**
 * What booking returns. `checkoutUrl` is where the Guest pays the Deposit;
 * it is `null` when there is no Deposit — the Reservation is then already
 * confirmed (no Checkout Session, no expiry) and the Guest goes straight to
 * their Ticket.
 */
export type CreateReservationResult = {
	reservation: Reservation;
	checkoutUrl: string | null;
	expiresAt: Date | null;
};

/**
 * Store a booking's Extras snapshots (issue 068) on the just-created
 * Reservation. Must run inside the booking transaction.
 */
async function insertReservationExtras(
	tx: typeof db,
	reservationId: string,
	snapshots: ReservationExtraSnapshot[]
) {
	if (snapshots.length === 0) return;
	await tx.insert(reservationExtras).values(
		snapshots.map((snapshot) => ({ reservationId, ...snapshot }))
	);
}

/**
 * Create a reservation with atomic capacity locking
 * This prevents race conditions when multiple users book simultaneously
 */
export async function createReservation(input: CreateReservationInput): Promise<CreateReservationResult> {
	// Issue 025: only the two site languages are kept; anything else
	// (absent, or an unexpected value) means the language is unknown.
	const locale = input.locale === 'fr' || input.locale === 'en' ? input.locale : null;

	// Validate honeypot
	if (input.honeypot && input.honeypot.trim() !== '') {
		throw new Error('Invalid submission');
	}

	// Dietary Requirements are given only with explicit consent (issue 041).
	if (needsDietaryConsent(input.dietaryRequirements, input.dietaryConsent)) {
		throw new DietaryConsentRequiredError();
	}

	// Track Checkout Session ID for cleanup in case of transaction failure
	let checkoutSessionId: string | null = null;

	let result: CreateReservationResult;
	try {
		result = await db.transaction(async (tx: typeof db) => {
		// Steps 1–3: Event access, then lock and decrement capacity. The
		// unit price (snapshot at booking time) is the Seating's Service
		// price (issue 022); a Service without a price yet is refused.
		const { session, price } = await lockAndDecrementBookableSeating(tx, input.sessionId, input.quantity);

		// Step 4a: Validate and claim the promo code if provided
		let discount: PromoDiscount | null = null;
		let promotionCodeId: string | null = null;

		if (input.promoCode) {
			const promoResult = await validatePromoCode(input.promoCode, input.sessionId);
			if (!promoResult.valid) {
				throw new Error(`Invalid promotion code: ${promoResult.error}`);
			}
			discount = { discountType: promoResult.discountType, discountValue: promoResult.discountValue };
			promotionCodeId = promoResult.promotionCodeId;

			// Atomically claim the promo code slot
			await incrementRedemption(promotionCodeId, tx);
		}

		// Step 4b: Price through Pricing (issue 023): the discount applies to
		// the meal, the Event's Deposit rule splits the discounted total into
		// the Deposit charged now and the Balance due at the venue.
		const [event] = await tx
			.select({
				titleEn: events.titleEn,
				titleFr: events.titleFr,
				id: events.id,
				timeZone: events.timeZone,
				depositType: events.depositType,
				depositValue: events.depositValue,
				askDietaryRequirements: events.askDietaryRequirements,
			})
			.from(events)
			.where(eq(events.id, session.eventId));

		// Dietary Requirements (issue 041): kept only on an Event that asks,
		// with the instant the Guest consented. Consent was checked above.
		const dietaryAnswer = dietaryAnswerOf({
			asked: event?.askDietaryRequirements ?? false,
			answer: input.dietaryRequirements,
			consent: input.dietaryConsent,
			now: new Date(),
		});
		const dietary = dietaryAnswer === 'consent-required'
			? { dietaryRequirements: null, dietaryConsentAt: null }
			: dietaryAnswer;

		// Extras (issue 068): the Event's active ones, resolved under their
		// rows' lock — stock checked against every Reservation still holding
		// seats — and snapshotted onto the Reservation.
		const { snapshots: extraSnapshots, total: extrasTotal } = await resolveBookingExtras(
			tx,
			session.eventId,
			input.quantity,
			input.extras ?? []
		);

		const pricing = priceReservation({
			unitPrice: price.amount,
			seats: input.quantity,
			extrasTotal,
			discount,
			deposit: event ? depositRuleOf(event) : FULL_PAYMENT_DEPOSIT,
		});

		// Gift card (issue 065): the Promo Code discounts first, then the card
		// pays toward the Deposit. Read here, inside the booking transaction,
		// and redeemed below under the card's row lock, so concurrent bookings
		// on one card can never overspend it (a depleted card throws and rolls
		// the whole booking back).
		let cardAmount = 0;
		let cardCode: string | null = null;
		if (input.giftCardCode) {
			// Gift cards hold EUR only: they cannot pay a Deposit in another
			// currency.
			if (price.currency !== 'EUR') throw new GiftCardUnusableError('currency');
			const found = await findUsableGiftCard(input.giftCardCode, tx);
			if (!found.ok) throw new GiftCardUnusableError(found.reason);
			cardCode = found.card.code;
			cardAmount = splitDeposit(pricing.deposit, found.card.balance).card;
		}
		// What Stripe must charge: the Deposit minus the card's share (0 when
		// the card covers it all).
		const payableNow = pricing.deposit - cardAmount;

		// Redeem inside the transaction, once the Reservation exists to link
		// the ledger row to. Shared by both paths below.
		const redeemCardShare = async (reservationId: string) => {
			if (cardAmount <= 0 || !cardCode) return;
			const redeemed = await redeemGiftCard(cardCode, {
				amount: cardAmount,
				reason: 'booking',
				reservationId,
				tx
			});
			if (!redeemed.ok) throw new GiftCardUnusableError('empty');
		};

		// Step 5: Generate secure access token
		const accessToken = generateAccessToken();

		// Nothing for Stripe to charge (rule 'none', a zero price, a 100 %
		// Promo Code, or a gift card covering the whole Deposit — issue 065):
		// the Reservation is confirmed right away — a regular paid-path
		// booking, NOT comp — with no Payment row; the card's share is
		// redeemed and the Ticket sent once the transaction commits.
		if (payableNow === 0) {
			const now = new Date();
			const [reservation] = await tx.insert(reservations).values({
				eventSessionId: input.sessionId,
				guestEmail: input.email,
				...guestNameColumns(input),
				guestPhone: input.phone ?? null,
				notificationPreference: input.notificationPreference ?? 'both',
				quantity: input.quantity,
				totalAmount: pricing.total,
				depositAmount: pricing.deposit,
				balanceAmount: pricing.balance,
				currency: price.currency,
				status: 'confirmed',
				accessToken,
				// expiresAt only gates cleanup of `pending` Reservations.
				expiresAt: now,
				confirmedAt: now,
				isComp: false,
				locale,
				ipAddress: input.ipAddress ?? null,
				userAgent: input.userAgent ?? null,
				promotionCodeId,
				discountAmount: pricing.discount,
				marketingConsent: input.marketingConsent === true,
				// The card's share of the Deposit (issue 065).
				giftCardAmount: cardAmount,
				...dietary,
			}).returning();

			// The redemption joins the booking's transaction, under the card's
			// row lock (issue 065).
			await redeemCardShare(reservation.id);

			// The Extras' snapshots (issue 068).
			await insertReservationExtras(tx, reservation.id, extraSnapshots);

			// Newsletter (issue 052): confirmed without payment, so subscribed
			// and confirmed at once — in the booking's own transaction.
			await subscribeFromReservation(tx, reservation);

			return { reservation, checkoutUrl: null, expiresAt: null };
		}

		// Step 6: Calculate expiration time (15 minutes default)
		const expiryMinutes = env.RESERVATION_EXPIRY_MINUTES || 15;
		const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000);

		// Step 7: Create reservation record
		const [reservation] = await tx.insert(reservations).values({
			eventSessionId: input.sessionId,
			guestEmail: input.email,
			...guestNameColumns(input),
			guestPhone: input.phone ?? null,
			notificationPreference: input.notificationPreference ?? 'both',
			quantity: input.quantity,
			totalAmount: pricing.total,
			depositAmount: pricing.deposit,
			balanceAmount: pricing.balance,
			currency: price.currency,
			status: 'pending',
			accessToken,
			expiresAt,
			locale,
			ipAddress: input.ipAddress ?? null,
			userAgent: input.userAgent ?? null,
			promotionCodeId,
			discountAmount: pricing.discount,
			marketingConsent: input.marketingConsent === true,
			// The card's share of the Deposit (issue 065).
			giftCardAmount: cardAmount,
			...dietary,
		}).returning();

		// Redeemed before the Checkout Session exists, so a card that lost a
		// race rolls the booking back before anything reaches Stripe.
		await redeemCardShare(reservation.id);

		// The Extras' snapshots (issue 068).
		await insertReservationExtras(tx, reservation.id, extraSnapshots);

		// Step 8: Create Stripe Checkout Session (hosted payment page) for
		// what is left of the Deposit after the gift card's share (issue 065)
		// — one line item of that amount, so Stripe charges exactly that (the
		// Promo Code and the card are already in it). A Deposit below the
		// whole total is named as such.
		const seatingLabel = `${seatingTitle(session, 'en', { timeZone: event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE })}${event && (event.titleEn || event.titleFr) ? ` — ${event.titleEn || event.titleFr}` : ''}`;
		const checkoutSession = await createCheckoutSession({
			reservationId: reservation.id,
			accessToken,
			amount: payableNow,
			currency: price.currency,
			quantity: input.quantity,
			productName: pricing.balance > 0
				? `Acompte / Deposit — ${seatingLabel} × ${input.quantity}`
				: seatingLabel,
			customerEmail: input.email,
			metadata: {
				reservationId: reservation.id,
				sessionId: session.id,
				guestEmail: input.email,
			},
			successUrl: `${env.PUBLIC_URL}/tickets/${accessToken}?success=true`,
			cancelUrl: event
				? `${env.PUBLIC_URL}/events/${event.id}`
				: `${env.PUBLIC_URL}/events`,
			expiresAt,
		});

		// Store Checkout Session ID for potential cleanup
		checkoutSessionId = checkoutSession.id;

		// Step 9: Store payment record (the Deposit charged) using checkout session ID as the identifier.
		// payment_intent is null at session creation time on this Stripe API version —
		// it is populated when checkout.session.completed fires and we update it then.
		await tx.insert(payments).values({
			reservationId: reservation.id,
			stripePaymentIntentId: checkoutSession.id, // placeholder; updated by webhook
			stripeClientSecret: null,
			amount: payableNow,
			currency: price.currency,
			status: 'pending',
			idempotencyKey: `reservation-${reservation.id}`,
		});

		// Transaction commits here - capacity is locked, reservation created
		return {
			reservation,
			checkoutUrl: checkoutSession.url!,
			expiresAt,
		};
		});
	} catch (error) {
		// Transaction failed - clean up orphaned Checkout Session
		if (checkoutSessionId) {
			try {
				const { cancelCheckoutSession } = await import('./stripe');
				await cancelCheckoutSession(checkoutSessionId);
				logger.info(`[Reservation Cleanup] Cleaned up orphaned Checkout Session ${checkoutSessionId} after transaction failure`);
			} catch (cancelError) {
				logger.error({ err: cancelError, checkoutSessionId }, '[Reservation Cleanup] Failed to cancel orphaned Checkout Session');
			}
		}
		throw error;
	}

	// Counted once committed, so a rolled-back booking never is (the
	// monitoring dashboard's Bookings panel).
	incrementReservationCounter('created');

	// Confirmed without Stripe (no Deposit): send the Ticket now that the
	// booking is committed, as the Stripe webhook does for a paid one. A
	// failure is logged and never undoes the booking.
	if (result.checkoutUrl === null) {
		incrementReservationCounter('confirmed');
		await sendConfirmedTicket(result.reservation.id);
	}

	return result;
}

/** Load a committed, confirmed Reservation with its Seating and Event and
 * send its Ticket. Never throws. */
async function sendConfirmedTicket(reservationId: string) {
	try {
		const reservation = await db.query.reservations.findFirst({
			where: eq(reservations.id, reservationId),
			with: { eventSession: { with: { event: true } } },
		});
		if (!reservation) return;
		const { sendTicketNotifications } = await import('./ticket-notifications');
		await sendTicketNotifications(reservation);
	} catch (error) {
		logger.error({ err: error, reservationId }, 'Failed to send the Ticket for a booking with no Deposit');
	}
}

/**
 * Create a comp (complimentary) Reservation directly from the admin UI.
 *
 * Locks the Seating row and decrements its capacity the same way as a
 * paying Guest's checkout, so a comp booking and a paid booking can never
 * race each other into an inconsistent counter.
 *
 * Unlike a paying Guest, a Comp may overflow the Seating (issue 045): the
 * available counter is decremented but floored at 0, the way a Walk-in's
 * is. The Seating must still be published and not yet started — those
 * two checks stay, unlike a Walk-in — and the function reports how many
 * seats beyond capacity it took (`overflowSeats`, 0 when the Seating had
 * room or has no limit).
 *
 * Unlike a paid booking, no Stripe Checkout Session and no Payment record
 * are created — the Reservation is created directly with status
 * `confirmed` and `isComp: true`, which keeps it consistent with paid
 * Reservations for Ticket generation and capacity accounting, while
 * remaining distinguishable in admin views, CSV exports, and analytics.
 */
export async function createCompReservation(input: CreateCompReservationInput) {
	const created = await db.transaction(async (tx: typeof db) => {
		// Issue 045: a Comp goes through on a full Seating, like a Walk-in.
		// The helper locks the row and returns it as it was before the
		// decrement; publication and start time are still refused here (a
		// throw rolls the decrement back), unlike a Walk-in.
		const session = await lockAndDecrementSeatingAllowingOverflow(tx, input.sessionId, input.quantity);
		if (!session.published) {
			throw new Error('Session not found or not published');
		}
		if (session.startTime <= new Date()) {
			throw new Error('Cannot book tickets for a session that has already started');
		}
		// Seats beyond the available count, 0 when within or without a limit.
		const overflowSeats =
			session.availableCapacity !== null && session.availableCapacity < input.quantity
				? input.quantity - session.availableCapacity
				: 0;
		// Nothing is charged; the currency follows the Seating's price
		// (EUR while its Service has none yet).
		const price = await getSeatingPrice(tx, session.id);

		const accessToken = generateAccessToken();
		const now = new Date();

		// Comp reservations skip the pending -> Stripe Checkout -> webhook
		// confirmation flow entirely: created already `confirmed`, with no
		// Payment record (no money is ever collected) and no expiry countdown
		// (expiresAt only gates cleanup of `pending` reservations).
		const [reservation] = await tx.insert(reservations).values({
			eventSessionId: input.sessionId,
			guestEmail: input.email,
			...guestNameColumns(input),
			guestPhone: input.phone ?? null,
			notificationPreference: input.notificationPreference ?? 'both',
			quantity: input.quantity,
			// Nothing to collect: no Deposit, no Balance.
			totalAmount: 0,
			depositAmount: 0,
			balanceAmount: 0,
			currency: price?.currency ?? 'EUR',
			status: 'confirmed',
			accessToken,
			expiresAt: now,
			confirmedAt: now,
			isComp: true,
		}).returning();

		const [event] = await tx
			.select({
				titleEn: events.titleEn,
				titleFr: events.titleFr,
				id: events.id,
				locationEn: events.locationEn,
				locationFr: events.locationFr,
				timeZone: events.timeZone,
				venueNameEn: events.venueNameEn,
				venueNameFr: events.venueNameFr,
				streetAddressEn: events.streetAddressEn,
				streetAddressFr: events.streetAddressFr,
				cityEn: events.cityEn,
				cityFr: events.cityFr,
				countryEn: events.countryEn,
				countryFr: events.countryFr,
				postalCode: events.postalCode,
				// Practical Info (issue 040): Ticket holders only.
				practicalInfoEn: events.practicalInfoEn,
				practicalInfoFr: events.practicalInfoFr,
			})
			.from(events)
			.where(eq(events.id, session.eventId));

		return { reservation, session, event, overflowSeats };
	});

	// Issue the Ticket the same way a paying Guest's checkout success webhook
	// does — reusing the same email/QR-code path (handleCheckoutSuccess /
	// handlePaymentSuccess in ./payments.ts call this exact function).
	try {
		const { sendTicketConfirmationEmail } = await import('./email');
		await sendTicketConfirmationEmail({
			guestEmail: created.reservation.guestEmail,
			guestName: created.reservation.guestName,
			accessToken: created.reservation.accessToken,
			reservation: created.reservation,
			session: created.session,
			event: {
				titleEn: created.event?.titleEn ?? '',
				titleFr: created.event?.titleFr ?? '',
				id: created.event?.id ?? '',
				locationEn: created.event?.locationEn ?? '',
				locationFr: created.event?.locationFr ?? null,
				timeZone: created.event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE,
				venueNameEn: created.event?.venueNameEn ?? null,
				venueNameFr: created.event?.venueNameFr ?? null,
				streetAddressEn: created.event?.streetAddressEn ?? null,
				streetAddressFr: created.event?.streetAddressFr ?? null,
				cityEn: created.event?.cityEn ?? null,
				cityFr: created.event?.cityFr ?? null,
				countryEn: created.event?.countryEn ?? null,
				countryFr: created.event?.countryFr ?? null,
				postalCode: created.event?.postalCode ?? null,
				// Practical Info (issue 040): Ticket holders only.
				practicalInfoEn: created.event?.practicalInfoEn ?? null,
				practicalInfoFr: created.event?.practicalInfoFr ?? null,
			},
			// Issue 026: the email is written in the Guest's language.
			locale: (created.reservation.locale as 'fr' | 'en' | null) ?? null,
		});
	} catch (error) {
		logger.error({ err: error }, 'Failed to send comp ticket confirmation email');
		// Don't throw - the reservation was created successfully; the ticket
		// is still reachable via its access token even if the email failed.
	}

	return { reservation: created.reservation, overflowSeats: created.overflowSeats };
}

export type CreateStaffReservationInput = {
	kind: 'walk_in' | 'comp';
	sessionId: string;
	firstName?: string;
	lastName?: string;
	/** @deprecated One name, split at its first space. */
	name?: string;
	quantity: number;
	email?: string;
	phone?: string;
	actorId: string;
};

/**
 * Create a Reservation made on the spot by Staff (issue 020: a Walk-in).
 *
 * Unlike a paid booking there is no Stripe Checkout Session and no Payment
 * record: the Reservation is created directly `confirmed`, owes its full
 * price as its Balance (no Deposit), and no Ticket email is sent — Staff
 * seated the party, there is nobody to email.
 *
 * The caller may pass its own transaction so the Reservation is created
 * atomically with what surrounds it (the Walk-in's or the Comp's Check-in,
 * issues 021 and 022).
 */
export async function createStaffReservation(
	input: CreateStaffReservationInput,
	tx: typeof db = db
) {
	// A Walk-in may overflow the Seating: the available counter is
	// decremented but floored at 0, and Seatings that already started are
	// allowed (that is the point).
	const session = await lockAndDecrementSeatingAllowingOverflow(tx, input.sessionId, input.quantity);
	const price = await getSeatingPrice(tx, session.id);

	const accessToken = generateAccessToken();
	const now = new Date();
	const isComp = input.kind === 'comp';
	const total = isComp ? 0 : (price?.amount ?? 0) * input.quantity;

	const [reservation] = await tx.insert(reservations).values({
		eventSessionId: input.sessionId,
		guestEmail: input.email ?? null,
		...guestNameColumns(input),
		guestPhone: input.phone ?? null,
		notificationPreference: 'both',
		quantity: input.quantity,
		// Everything is owed on site: no Deposit, the full price as Balance.
		// A Comp is offered: it owes nothing at all.
		totalAmount: total,
		depositAmount: 0,
		balanceAmount: total,
		currency: price?.currency ?? 'EUR',
		status: 'confirmed',
		accessToken,
		expiresAt: now,
		confirmedAt: now,
		origin: input.kind === 'comp' ? 'staff' : input.kind,
		isComp,
		madeBy: input.actorId,
	}).returning();

	return { reservation };
}

/**
 * Get reservation by access token (for ticket display)
 */
export async function getReservationByToken(token: string): Promise<ReservationWithDetails | null> {
	const reservation = await db.query.reservations.findFirst({
		where: eq(reservations.accessToken, token),
		with: {
			eventSession: {
				with: {
					event: {
						columns: {
							id: true,
							titleEn: true,
							titleFr: true,
							locationEn: true,
							timeZone: true,
							locationFr: true,
							venueNameEn: true,
							venueNameFr: true,
							streetAddressEn: true,
							streetAddressFr: true,
							cityEn: true,
							cityFr: true,
							countryEn: true,
							countryFr: true,
							// Practical Info (issue 040): Ticket holders only.
							practicalInfoEn: true,
							practicalInfoFr: true,
							// The Refund Policy shown on the Ticket (issue 027).
							refundPolicyType: true,
							refundPolicyTextEn: true,
							refundPolicyTextFr: true,
							refundPolicyTiers: true,
						},
						with: {
							coverMedia: true,
						},
					},
				},
			},
			payment: true,
		},
	});

	return reservation ?? null;
}

/**
 * Look up a Guest's confirmed Reservations by email and re-send the Ticket
 * confirmation email for each one found.
 *
 * Deliberately returns void — callers must NOT branch on whether any
 * Reservations were found, since this powers the public "find my ticket"
 * lookup and revealing that would turn it into an email-enumeration oracle.
 * Any Reservation lookup/send failures are logged and swallowed for the
 * same reason.
 */
export async function resendTicketsForEmail(email: string): Promise<void> {
	let matches: ReservationWithDetails[] = [];

	try {
		matches = await db.query.reservations.findMany({
			where: and(
				eq(reservations.guestEmail, email),
				eq(reservations.status, 'confirmed')
			),
			with: {
				eventSession: {
					with: {
						event: {
							columns: {
								id: true,
								titleEn: true,
								titleFr: true,
								locationEn: true,
								timeZone: true,
								locationFr: true,
								venueNameEn: true,
								venueNameFr: true,
								streetAddressEn: true,
								streetAddressFr: true,
								cityEn: true,
								cityFr: true,
								countryEn: true,
								countryFr: true,
								// The email's address line starts with it.
								postalCode: true,
								// Practical Info (issue 040): the re-sent confirmation
								// email carries it, like the Ticket.
								practicalInfoEn: true,
								practicalInfoFr: true,
							},
						},
					},
				},
				payment: true,
			},
		});
	} catch (error) {
		logger.error({ err: error }, '[FindTicket] Failed to look up reservations by email');
		return;
	}

	const { sendTicketConfirmationEmail } = await import('./email');

	for (const reservation of matches) {
		try {
			await sendTicketConfirmationEmail({
				reservation: reservation as any,
				session: reservation.eventSession as any,
				event: {
					titleEn: reservation.eventSession.event.titleEn,
					titleFr: reservation.eventSession.event.titleFr,
					id: reservation.eventSession.event.id,
					locationEn: reservation.eventSession.event.locationEn,
					locationFr: reservation.eventSession.event.locationFr,
					timeZone: reservation.eventSession.event.timeZone,
					venueNameEn: reservation.eventSession.event.venueNameEn,
					venueNameFr: reservation.eventSession.event.venueNameFr,
					streetAddressEn: reservation.eventSession.event.streetAddressEn,
					streetAddressFr: reservation.eventSession.event.streetAddressFr,
					cityEn: reservation.eventSession.event.cityEn,
					cityFr: reservation.eventSession.event.cityFr,
					countryEn: reservation.eventSession.event.countryEn,
					countryFr: reservation.eventSession.event.countryFr,
					postalCode: reservation.eventSession.event.postalCode,
					// Practical Info (issue 040): Ticket holders only.
					practicalInfoEn: reservation.eventSession.event.practicalInfoEn,
					practicalInfoFr: reservation.eventSession.event.practicalInfoFr,
				},
				guestName: reservation.guestName,
				guestEmail: reservation.guestEmail,
				accessToken: reservation.accessToken,
				// Issue 026: each re-sent email uses its own Reservation's language.
				locale: (reservation.locale as 'fr' | 'en' | null) ?? null,
			});
		} catch (error) {
			logger.error(
				{ err: error, reservationId: reservation.id },
				'[FindTicket] Failed to resend ticket confirmation email'
			);
			// Continue with any other matching reservations rather than aborting the batch
		}
	}
}

/**
 * Get reservation by ID (for admin or status checks)
 */
export async function getReservationById(id: string): Promise<ReservationWithDetails> {
	const reservation = await db.query.reservations.findFirst({
		where: eq(reservations.id, id),
		with: {
			eventSession: {
				with: {
					event: {
						columns: {
							id: true,
							titleEn: true,
							titleFr: true,
							locationEn: true,
							timeZone: true,
							locationFr: true,
							venueNameEn: true,
							venueNameFr: true,
							streetAddressEn: true,
							streetAddressFr: true,
							cityEn: true,
							cityFr: true,
							countryEn: true,
							countryFr: true,
							// Issue 047: the Admin party-size dialog's refund suggestion.
							refundPolicyType: true,
							refundPolicyTextEn: true,
							refundPolicyTextFr: true,
							refundPolicyTiers: true,
						},
					},
				},
			},
			payment: true,
		},
	});

	if (!reservation) {
		throw new Error('Reservation not found');
	}

	return reservation;
}

/**
 * Cancel a confirmed reservation and refund it in full - Admin API.
 *
 * The cancellation is the Reservation transitions module's conditional
 * confirmed → cancelled (capacity restored once, concurrent cancels lose);
 * the full refund is made after the commit with an idempotency key.
 */
export async function cancelReservationWithRefund(reservationId: string) {
	const reservation = await loadReservationForCancel(reservationId);
	if (reservation.status !== 'confirmed') {
		throw new Error('Only confirmed reservations can be cancelled');
	}
	// A Reservation fully paid by gift card has no Payment row (issue 065);
	// its refund goes back to the card, not through Stripe.
	if (!reservation.payment && reservation.giftCardAmount <= 0) {
		throw new Error('Payment not found for this reservation');
	}

	const outcome = await cancelReservationTransition(reservationId, { from: ['confirmed'] });
	if (!outcome.won) {
		throw new Error('Only confirmed reservations can be cancelled');
	}
	await notifyWaitlistOfFreedSeats(outcome);

	// The refund covers both shares of the Deposit (issue 065): the card's
	// share is credited back to the card first, Stripe refunds the rest.
	// A Reservation fully paid by card has no Payment row — its whole
	// Deposit is refunded to the card.
	const cardShare = await creditableGiftCardShare(db, reservationId);
	const stripeRemaining = reservation.payment
		? reservation.payment.amount - reservation.payment.refundedAmount
		: 0;
	const remaining = cardShare + stripeRemaining;
	const refund = remaining > 0
		? await applyRefundWithGiftCard(reservation, reservation.payment ?? null, remaining, `admin-cancel-refund-${reservationId}`)
		: null;

	// The combined cancellation + refund notification (or a plain
	// cancellation one if nothing could be refunded).
	await notifyGuestOfCancellation(reservation, refund);

	if (remaining > 0 && !refund) {
		throw new Error('Reservation cancelled, but the refund failed; retry it from the Reservation page');
	}
	return { success: true, refund };
}

/** A Reservation with what cancelling, refunding and notifying need. */
async function loadReservationForCancel(reservationId: string) {
	const reservation = await db.query.reservations.findFirst({
		where: eq(reservations.id, reservationId),
		with: {
			payment: true,
			eventSession: { with: { event: true } },
		},
	});
	if (!reservation) {
		throw new Error('Reservation not found');
	}
	return reservation;
}

/**
 * Find expired reservations for cleanup job
 */
export async function findExpiredReservations() {
	return await db.query.reservations.findMany({
		where: and(
			eq(reservations.status, 'pending'),
			lt(reservations.expiresAt, new Date())
		),
		with: {
			payment: true,
		},
	});
}

/**
 * Mark a reservation as expired (its hold ran out) and restore capacity,
 * through the Reservation transitions module: a Reservation confirmed in the
 * meantime is left alone, and capacity is restored once however often this
 * runs. The Stripe side is closed separately by the expiry job.
 */
export async function expireReservation(reservationId: string) {
	const outcome = await expireReservationOnHoldTimeout(reservationId);

	// Notify waitlist after transaction commits (if capacity was restored)
	if (outcome.won && outcome.allowWaitlist && outcome.quantity > 0) {
		try {
			const { notifyWaitlist } = await import('./waitlist');
			await notifyWaitlist(outcome.eventSessionId, outcome.quantity);
			logger.info(`[Waitlist] Notified for session ${outcome.eventSessionId} with ${outcome.quantity} tickets available`);
		} catch (error) {
			logger.error({ err: error }, '[Waitlist] Failed to notify');
			// Don't throw - expiration was successful
		}
	}
}

/**
 * Payments whose Reservation expired while their Stripe side (Checkout
 * Session or PaymentIntent) may still be open: the payment is still
 * `pending`. The expiry job closes them, retrying on its next run until
 * Stripe answers.
 */
export async function findExpiredPaymentsToClose() {
	return await db
		.select({ id: payments.id, stripePaymentIntentId: payments.stripePaymentIntentId })
		.from(payments)
		.innerJoin(reservations, eq(payments.reservationId, reservations.id))
		.where(and(eq(reservations.status, 'expired'), eq(payments.status, 'pending')));
}

/** Record that an expired Reservation's payment is closed on Stripe's side. */
export async function markExpiredPaymentClosed(paymentId: string) {
	await db.update(payments)
		.set({ status: 'failed', lastError: 'Reservation expired', updatedAt: new Date() })
		.where(and(eq(payments.id, paymentId), eq(payments.status, 'pending')));
}

/**
 * Cancel reservation (without refund) - admin action.
 *
 * The Reservation transitions module's conditional cancel (of a confirmed
 * or still-pending Reservation): capacity is restored and the guest
 * notified once, however many cancels race.
 */
export async function cancelReservation(reservationId: string) {
	const reservation = await loadReservationForCancel(reservationId);

	const outcome = await cancelReservationTransition(reservationId, { from: ['confirmed', 'pending'] });
	if (!outcome.won) {
		throw new Error('Reservation is already cancelled');
	}
	await notifyWaitlistOfFreedSeats(outcome);
	await notifyGuestOfCancellation(reservation, null);

	return {
		success: true,
		sessionId: outcome.eventSessionId,
		quantity: outcome.quantity,
		allowWaitlist: outcome.allowWaitlist,
	};
}

/**
 * Process refund for a reservation - admin action.
 *
 * By default refunds the full remaining refundable balance. Pass `amount`
 * (in cents) to issue a partial refund instead; it must be greater than
 * zero and no more than the remaining refundable balance.
 *
 * A Reservation that isn't cancelled yet is cancelled first, through the
 * Reservation transitions module (capacity restored once). The Stripe
 * refund follows the commit, with an idempotency key derived from the
 * payment's state, so a double submission refunds once.
 */
export async function processRefund(
	reservationId: string,
	amount?: number,
	options: {
		/** Refuse a Reservation that is already cancelled (a cancellation
		 * with refund, issue 028) instead of refunding it again. */
		cancelling?: boolean;
	} = {}
) {
	const reservation = await loadReservationForCancel(reservationId);

	if (options.cancelling && reservation.status === 'cancelled') {
		throw new Error('Reservation is already cancelled');
	}

	// A Reservation fully paid by gift card has no Payment row (issue 065);
	// its refundable amount is its card share, credited back to the card.
	const cardShare = await creditableGiftCardShare(db, reservationId);
	if (!reservation.payment) {
		if (cardShare <= 0) {
			throw new Error('Payment not found for this reservation');
		}
		if (reservation.status !== 'cancelled') {
			const outcome = await cancelReservationTransition(reservationId, { from: ['confirmed', 'pending'] });
			if (outcome.won) await notifyWaitlistOfFreedSeats(outcome);
			else if (options.cancelling) throw new Error('Reservation is already cancelled');
		}
		const refund = await applyRefundWithGiftCard(reservation, null, cardShare, `refund-${reservationId}-card-${cardShare}`);
		if (!refund) {
			throw new Error('The refund failed; the Reservation is cancelled, retry the refund');
		}
		await notifyGuestOfCancellation(reservation, refund);
		return { success: true, refund };
	}

	if (reservation.payment.status !== 'succeeded' && reservation.payment.status !== 'partially_refunded') {
		throw new Error('Can only refund successful payments');
	}

	// Check if already fully refunded — including the gift card's share
	// (issue 065), which refunds to the card before Stripe's remainder.
	const alreadyRefunded = reservation.payment.refundedAmount || 0;
	const remainingBalance = reservation.payment.amount - alreadyRefunded + cardShare;
	if (remainingBalance <= 0) {
		throw new Error('Payment has already been fully refunded');
	}

	if (amount !== undefined) {
		if (!Number.isFinite(amount) || amount <= 0) {
			throw new Error('Refund amount must be greater than zero');
		}
		if (amount > remainingBalance) {
			throw new Error('Refund amount exceeds the remaining refundable balance');
		}
	}

	// Default to refunding the full remaining balance; otherwise refund
	// exactly the requested (already-validated) partial amount.
	const refundAmount = amount ?? remainingBalance;

	// If not already cancelled, cancel the reservation (once).
	if (reservation.status !== 'cancelled') {
		const outcome = await cancelReservationTransition(reservationId, { from: ['confirmed', 'pending'] });
		if (outcome.won) {
			await notifyWaitlistOfFreedSeats(outcome);
		} else if (options.cancelling) {
			throw new Error('Reservation is already cancelled');
		}
	}

	const refund = await applyRefundWithGiftCard(
		reservation,
		reservation.payment,
		refundAmount,
		`refund-${reservation.payment.id}-${alreadyRefunded}-${refundAmount}`
	);
	if (!refund) {
		throw new Error('The refund failed; the Reservation is cancelled, retry the refund');
	}

	await notifyGuestOfCancellation(reservation, refund, {
		isPartialRefund: alreadyRefunded + (refund?.amount ?? 0) < reservation.payment.amount + reservation.giftCardAmount,
	});

	return { success: true, refund };
}

/**
 * Send reminder email/SMS for a reservation - admin action
 */
export async function sendReservationReminder(reservationId: string) {
	const reservation = await getReservationById(reservationId);

	if (reservation.status !== 'confirmed') {
		throw new Error('Can only send reminders for confirmed reservations');
	}

	// Re-send ticket confirmation email
	const { sendTicketConfirmationEmail } = await import('./email');
	await sendTicketConfirmationEmail({
		reservation: reservation as any,
		session: reservation.eventSession as any,
		event: {
			titleEn: reservation.eventSession.event.titleEn,
			titleFr: reservation.eventSession.event.titleFr,
			id: reservation.eventSession.event.id,
			locationEn: reservation.eventSession.event.locationEn,
			timeZone: reservation.eventSession.event.timeZone,
		},
		guestName: reservation.guestName,
		guestEmail: reservation.guestEmail,
		accessToken: reservation.accessToken,
		// Issue 026: the email is written in the Guest's language.
		locale: (reservation.locale as 'fr' | 'en' | null) ?? null,
	});

	// Send SMS if phone number exists and preference is not email-only
	if (reservation.guestPhone && reservation.notificationPreference !== 'email') {
		try {
			const { sendTicketReminderSMS } = await import('./sms');
			await sendTicketReminderSMS({
				phone: reservation.guestPhone,
				name: reservation.guestName,
				event: reservation.eventSession.event,
				eventTime: reservation.eventSession.startTime,
				timeZone: reservation.eventSession.event.timeZone,
				// Issue 027: the SMS is written in the Guest's language.
				locale: (reservation.locale as 'fr' | 'en' | null) ?? null,
			});
		} catch (error) {
			logger.error({ err: error }, 'Failed to send reminder SMS');
			// Don't throw - email might have been sent
		}
	}

	return { success: true };
}

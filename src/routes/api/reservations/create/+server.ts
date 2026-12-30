import { logger } from '#lib/server/logger.ts';
import { createReservationSchema } from '#lib/server/validators/reservations.ts';
import { createReservation, DietaryConsentRequiredError, PromoCodeUnusableError, GiftCardUnusableError, SeatingNotBookableError } from '#lib/server/services/reservations.ts';
import { ExtraSoldOutError } from '#lib/server/services/event-extras.ts';
import { checkRateLimit } from '#lib/server/rate-limit.ts';
import { validateCsrfToken } from '#lib/server/csrf.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, getClientAddress, locals }) => {
	const ip = getClientAddress();

	// CSRF validation
	if (!validateCsrfToken(request, locals.csrfToken)) {
		return Response.json(
			{ error: 'Invalid CSRF token', code: 'CSRF_ERROR' },
			{ status: 403 }
		);
	}

	// Rate limit: the reservation-create policy allows 10 attempts per
	// 10 minutes per client IP (app config, src/lib/server/env.ts).
	const decision = await checkRateLimit('reservation-create', ip);
	if (decision.status === 'unavailable') {
		logger.error('Rate limiter unavailable, rejecting reservation creation');
		return Response.json(
			{ error: 'Service temporarily unavailable. Please try again shortly.', code: 'RATE_LIMITER_UNAVAILABLE' },
			{ status: 503 }
		);
	}
	if (decision.status === 'denied') {
		return Response.json(
			{
				error: `Too many reservation attempts. Please try again in ${Math.ceil(decision.retryAfterSeconds / 60)} minutes.`,
				code: 'RATE_LIMIT_EXCEEDED',
				retryAfterSeconds: decision.retryAfterSeconds,
			},
			{ status: 429, headers: { 'Retry-After': String(decision.retryAfterSeconds) } }
		);
	}

	// The Guest's language (issue 068), for the sold-out Extra's message.
	let locale: string | null = null;

	try {
		const data = await request.json();
		const userAgent = request.headers.get('user-agent');

		// Validate input
		const validated = createReservationSchema.safeParse(data);

		if (!validated.success) {
			return Response.json(
				{
					error: 'Invalid input',
					details: validated.error.flatten().fieldErrors,
				},
				{ status: 400 }
			);
		}

		locale = typeof validated.data.locale === 'string' ? validated.data.locale : null;

		// Create reservation with capacity lock
		const result = await createReservation({
			...validated.data,
			phone: validated.data.phone ?? undefined,
			ipAddress: ip,
			userAgent: userAgent ?? undefined,
			locale,
		});

		return Response.json(
			{
				reservationId: result.reservation.id,
				// null when there is no Deposit: the Reservation is already
				// confirmed and the Guest goes straight to `ticketUrl`.
				checkoutUrl: result.checkoutUrl,
				ticketUrl: `/tickets/${result.reservation.accessToken}?success=true`,
				status: result.reservation.status,
				expiresAt: result.expiresAt,
				accessToken: result.reservation.accessToken,
			},
			{ status: 201 }
		);
	} catch (error) {
		logger.error({ err: error }, 'Reservation creation error');

		// Event access refused the Seating (issue 030): a Seating of an
		// unpublished Event, or an unpublished one, is simply not found.
		if (error instanceof SeatingNotBookableError) {
			switch (error.reason) {
				case 'event-not-published':
				case 'seating-unpublished':
					return Response.json({ error: 'Session not found', code: 'NOT_FOUND' }, { status: 404 });
				case 'not-priced':
					// The Seating's Service has no price yet (issue 022).
					return Response.json({ error: 'This session is not open for booking yet', code: 'NOT_PRICED' }, { status: 409 });
				case 'started':
					return Response.json({ error: 'This session has already started', code: 'SESSION_STARTED' }, { status: 400 });
				// Outside the Booking Window (issue 035).
				case 'not-open':
					return Response.json(
						{ error: 'Bookings for this session are not open yet', code: 'BOOKING_NOT_OPEN', opensAt: error.opensAt?.toISOString() ?? null },
						{ status: 409 }
					);
				case 'closed':
					return Response.json({ error: 'Bookings for this session are closed', code: 'BOOKING_CLOSED' }, { status: 409 });
				case 'full':
					return Response.json({ error: 'Session is sold out', code: 'SOLD_OUT' }, { status: 409 });
			}
		}

		if (error instanceof ExtraSoldOutError) {
			// The Extra's name is in the message, in the Guest's language
			// (issue 068); both are given so the client can pick.
			return Response.json(
				{
					error: locale === 'fr' ? error.messageFr : error.messageEn,
					messages: { fr: error.messageFr, en: error.messageEn },
					code: 'EXTRA_SOLD_OUT',
				},
			{ status: 409 }
		);
		}

		if (error instanceof DietaryConsentRequiredError) {
			return Response.json({ error: error.message, code: 'DIETARY_CONSENT_REQUIRED' }, { status: 400 });
		}

		// A gift card that cannot pay (issue 065): its reason, in words.
		if (error instanceof GiftCardUnusableError) {
			const messages: Record<string, string> = {
				unknown: 'Unknown gift card',
				expired: 'This gift card has expired',
				cancelled: 'This gift card was cancelled',
				empty: 'This gift card has no balance left',
				currency: 'Gift cards can only pay for Events priced in euros',
			};
			return Response.json(
				{ error: messages[error.reason] ?? 'This gift card cannot be used', code: 'GIFT_CARD_UNUSABLE', reason: error.reason },
			{ status: 400 }
			);
		}

		// A promo code refused at the last step (issue 071): its reason, for the page to say in words.
		if (error instanceof PromoCodeUnusableError) {
			return Response.json(
				{ error: error.message, code: 'PROMO_CODE_UNUSABLE', reason: error.reason },
				{ status: 400 }
			);
		}

		if (error instanceof Error && error.message === 'Invalid submission') {
			return Response.json({ error: 'Invalid submission', code: 'SPAM_DETECTED' }, { status: 400 });
		}

		return Response.json({ error: 'Failed to create reservation', code: 'INTERNAL_ERROR' }, { status: 500 });
	}
};

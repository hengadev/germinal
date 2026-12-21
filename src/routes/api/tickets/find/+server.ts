import { logger } from '#lib/server/logger.ts';
import { findTicketSchema } from '#lib/server/validators/find-ticket.ts';
import { resendTicketsForEmail } from '#lib/server/services/reservations.ts';
import { checkRateLimit } from '#lib/server/rate-limit.ts';
import { validateCsrfToken } from '#lib/server/csrf.ts';
import type { RequestHandler } from './$types';

/**
 * Same response body regardless of whether a matching Reservation was
 * found — this is a deliberate anti-enumeration measure. Do not branch
 * this response on lookup results.
 */
const GENERIC_RESPONSE = {
	success: true,
	message:
		"If that email has any confirmed reservations, we've sent the ticket link(s) to it.",
};

export const POST: RequestHandler = async ({ request, getClientAddress, locals }) => {
	const ip = getClientAddress();

	// CSRF validation
	if (!validateCsrfToken(request, locals.csrfToken)) {
		return Response.json({ error: 'Invalid CSRF token' }, { status: 403 });
	}

	// Rate limit: the find-ticket policy allows 3 lookups per hour per
	// client IP — its own namespace and budget, independent of every other
	// Guest-facing action (reservation creation, Inquiry, waitlist join).
	const decision = await checkRateLimit('find-ticket', ip);
	if (decision.status === 'unavailable') {
		logger.error('Rate limiter unavailable, rejecting find-ticket lookup');
		return Response.json({ error: 'Service temporarily unavailable. Please try again shortly.' }, { status: 503 });
	}
	if (decision.status === 'denied') {
		return Response.json(
			{ error: `Too many attempts. Please try again in ${Math.ceil(decision.retryAfterSeconds / 60)} minutes.` },
			{ status: 429, headers: { 'Retry-After': String(decision.retryAfterSeconds) } }
		);
	}

	let data: unknown;
	try {
		data = await request.json();
	} catch {
		return Response.json({ error: 'Invalid request body' }, { status: 400 });
	}

	const validated = findTicketSchema.safeParse(data);

	if (!validated.success) {
		return Response.json(
			{ error: 'Invalid input', details: validated.error.flatten().fieldErrors },
			{ status: 400 }
		);
	}

	try {
		// resendTicketsForEmail never throws for "not found" and never reveals
		// whether it found anything — the response below is identical either way.
		await resendTicketsForEmail(validated.data.email);
	} catch (error) {
		logger.error({ err: error }, 'Find-ticket lookup error');
		// Still fall through to the generic response — do not leak failure detail.
	}

	return Response.json(GENERIC_RESPONSE);
};

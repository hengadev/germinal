import { getEventById } from '#lib/server/services/events.ts';
import { getSessionById } from '#lib/server/services/event-sessions.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, USE_MOCK_DATA } from '#lib/mock-data.ts';
import { error } from '@sveltejs/kit';
import { isUuid } from '#lib/utils/uuid.ts';
import type { PageServerLoad } from './$types';
import { seatingTitlesWithFallback } from '#lib/utils/seating-title.ts';
import { depositRuleOf } from '#lib/utils/pricing.ts';
import { refundPolicyOf } from '#lib/utils/refund-policy.ts';
import { loadSeatingAccess, toAccessEvent, toAccessSeating } from '#lib/server/services/event-access.ts';
import { loadBookableExtras } from '#lib/server/services/event-extras.ts';
import { db } from '#lib/server/db/index.ts';
import { eventAccess, seatingBooking, viewerOf } from '#lib/utils/event-access.ts';
import { withoutPracticalInfo } from '#lib/utils/practical-info.ts';

function mapSession(s: (typeof MOCK_SESSIONS)[number], timeZone: string) {
	return {
		id: s.id,
		...seatingTitlesWithFallback(s, { timeZone }),
		descriptionEn: (s as any).descriptionEn ?? null,
		descriptionFr: (s as any).descriptionFr ?? null,
		startTime: s.startTime.toISOString(),
		endTime: s.endTime.toISOString(),
		priceAmount: s.priceAmount,
		currency: s.currency,
		availableCapacity: s.availableCapacity,
		totalCapacity: s.totalCapacity,
		allowWaitlist: s.allowWaitlist,
		soldOut: s.availableCapacity === 0,
		isPast: s.startTime < new Date()
	};
}

export const load: PageServerLoad = async ({ params, locals }) => {
	const viewer = viewerOf(locals.user);

	if (USE_MOCK_DATA) {
		const event = MOCK_EVENTS.find((e) => e.id === params.id);
		if (!event || !eventAccess(event, viewer).visible) throw error(404, 'Event not found');

		const session = MOCK_SESSIONS.find(
			(s) => s.id === params.sessionId && s.eventId === event.id
		);
		if (!session) throw error(404, 'Session not found');

		// The same rule as the database path: the Admin preview (033) may
		// show a Draft's page, but its Seatings cannot be booked.
		const booking = seatingBooking({
			event,
			seating: toAccessSeating(
				session,
				session.priceAmount === null ? null : { amount: session.priceAmount, currency: session.currency, legacy: false }
			),
			viewer,
			now: new Date(),
		});
		if (!booking.bookable && booking.reason !== 'started' && booking.reason !== 'full') {
			throw error(404, 'Session not found');
		}

		return { event: withoutPracticalInfo(event), session: mapSession(session, event.timeZone), deposit: depositRuleOf(event), refundPolicy: refundPolicyOf(event), asksDietaryRequirements: (event as { askDietaryRequirements?: boolean }).askDietaryRequirements ?? false, extras: [], isMockMode: true };
	}

	try {
		const event = await getEventById(params.id);
		// Event access (issue 030): an Event the viewer may not see is not
		// found, and neither is a Seating of it that is unpublished or has
		// no price yet (issue 022) — those cannot be booked.
		if (!eventAccess(toAccessEvent(event), viewer).visible) throw error(404, 'Event not found');
		// An address cut or mistyped: not there, rather than a failure of the database.
		if (!isUuid(params.sessionId)) throw error(404, 'Session not found');
		const found = await loadSeatingAccess(db, params.sessionId);
		if (!found || found.eventId !== event.id) throw error(404, 'Session not found');
		const booking = seatingBooking({ event: found.event, seating: found.access, viewer, now: new Date() });
		if (!booking.bookable && booking.reason !== 'started' && booking.reason !== 'full') {
			throw error(404, 'Session not found');
		}
		const dbSession = await getSessionById(params.sessionId);
		if (!dbSession.price) throw error(404, 'Session not found');

		return {
			// The booking page never carries Practical Info (issue 040) — it is
			// given on the Ticket and in the emails, once the booking is made.
			event: withoutPracticalInfo(event),
			session: {
				id: dbSession.id,
				...seatingTitlesWithFallback(dbSession, { timeZone: event.timeZone }),
				descriptionEn: dbSession.descriptionEn ?? null,
				descriptionFr: dbSession.descriptionFr ?? null,
				startTime: dbSession.startTime.toISOString(),
				endTime: dbSession.endTime.toISOString(),
				priceAmount: dbSession.price.amount,
				currency: dbSession.price.currency,
				availableCapacity: dbSession.availableCapacity,
				totalCapacity: dbSession.totalCapacity,
				allowWaitlist: dbSession.allowWaitlist,
				soldOut: dbSession.availableCapacity === 0,
				isPast: dbSession.startTime < new Date()
			},
			// The Event's active Extras (issue 068), with their remaining stock.
			extras: await loadBookableExtras(event.id),
			// The Event's Deposit rule (issue 023): the Guest sees the total,
			// Deposit and Balance before paying.
			deposit: depositRuleOf(event),
			// Its Refund Policy (issue 027), shown before paying.
			refundPolicy: refundPolicyOf(event),
			// Whether the form asks for Dietary Requirements (issue 041).
			asksDietaryRequirements: event.askDietaryRequirements,
			isMockMode: false
		};
	} catch (err) {
		// Only what is not there is « introuvable »: any other failure is ours, answers 500 and
		// reaches the server's log.
		if (err instanceof Error && ['Event not found', 'Session not found', 'Cet événement n’existe plus. Rechargez la page.', 'Cette séance n’existe plus. Rechargez la page.'].includes(err.message)) {
			error(404, 'Not found');
		}
		throw err;
	}
};

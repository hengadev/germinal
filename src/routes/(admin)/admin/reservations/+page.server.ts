import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, MOCK_RESERVATIONS } from '#lib/mock-data.ts';
import type { PageServerLoad } from './$types';
import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { or, ilike } from 'drizzle-orm';
import { adminSeatingTitle, hasOwnTitle } from '#lib/utils/seating-title.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { giftCardPaidAtDoor } from '#lib/server/services/door-payments.ts';

export const load: PageServerLoad = async ({ url, locals }) => {
	// Carries Dietary Requirements (health data, issue 041): Admins only.
	requireAdmin(locals);
	// Get search query from URL
	const searchQuery = url.searchParams.get('q') || undefined;

	if (env.USE_MOCK_DATA) {
		// Mock mode - join reservations with sessions to get derived fields
		let reservations = MOCK_RESERVATIONS.map(r => {
			const session = MOCK_SESSIONS.find(s => s.id === r.eventSessionId);
			const event = MOCK_EVENTS.find(e => e.id === session?.eventId);
			return {
				id: r.id,
				guestName: r.guestName,
				guestEmail: r.guestEmail,
				quantity: r.quantity,
				totalAmount: r.totalAmount,
				// Mock rows carry no Deposit/Balance split: balance-due.ts treats
				// them as paid in full online (Deposit = total, Balance = 0).
				depositAmount: (r as { depositAmount?: number }).depositAmount ?? null,
				balanceAmount: (r as { balanceAmount?: number }).balanceAmount ?? null,
				currency: r.currency,
				status: r.status,
				createdAt: r.createdAt,
				confirmedAt: r.confirmedAt,
				eventTitle: adminEventTitle(event ?? {}),
				searchAlso: [event?.titleEn, session?.titleEn],
				seatingId: r.eventSessionId,
				sessionTitle: session && event ? adminSeatingTitle(session, { timeZone: event.timeZone }) : '',
				titled: Boolean(session) && hasOwnTitle(session!),
				timeZone: event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE,
				sessionStartTime: session?.startTime?.toISOString() || '',
				paymentStatus: r.paymentStatus,
				isComp: (r as { isComp?: boolean }).isComp ?? false,
				origin: ((r as { origin?: 'online' | 'staff' | 'walk_in' }).origin ?? 'online'),
				balanceSettledAt: null as string | null,
				balanceSettledAmount: 0,
				giftCardPaidAtDoor: 0,
				arrived: 0,
				// Dietary Requirements (issue 041): Admins only.
				dietaryRequirements: (r as { dietaryRequirements?: string | null }).dietaryRequirements ?? null
			};
		});

		// Apply search filter if provided
		if (searchQuery) {
			const query = searchQuery.toLowerCase();
			reservations = reservations.filter(r =>
				r.guestName.toLowerCase().includes(query) ||
				r.guestEmail?.toLowerCase().includes(query)
			);
		}

		return { reservations, searchQuery };
	}

	// Database mode - use actual database
	const { db } = await import('#lib/server/db/index.ts');
	const { reservations } = await import('#lib/server/db/schema.ts');
	const { desc } = await import('drizzle-orm');
	const { arrivedByReservation } = await import('#lib/server/services/check-ins.ts');

	// Build where clause for search
	let whereClause = undefined;
	if (searchQuery) {
		const searchTerm = `%${searchQuery}%`;
		whereClause = or(
			ilike(reservations.guestName, searchTerm),
			ilike(reservations.guestEmail, searchTerm)
		);
	}

	const allReservations = await db.query.reservations.findMany({
		where: whereClause,
		orderBy: [desc(reservations.createdAt)],
		extras: { giftCardPaidAtDoor: giftCardPaidAtDoor.as('gift_card_paid_at_door') },
		with: {
			eventSession: {
				with: {
					event: {
						columns: {
							titleEn: true,
							titleFr: true,
							timeZone: true
						}
					}
				}
			},
			payment: {
				columns: {
					status: true,
					amount: true,
					currency: true
				}
			}
		}
	});

	const arrived = await arrivedByReservation(allReservations.map((r: typeof allReservations[number]) => r.id));

	return {
		reservations: allReservations.map((r: typeof allReservations[number]) => ({
			id: r.id,
			guestName: r.guestName,
			guestEmail: r.guestEmail,
			quantity: r.quantity,
			totalAmount: r.totalAmount,
			depositAmount: r.depositAmount,
			balanceAmount: r.balanceAmount,
			currency: r.currency,
			status: r.status,
			createdAt: r.createdAt.toISOString(),
			confirmedAt: r.confirmedAt?.toISOString(),
			eventTitle: adminEventTitle(r.eventSession.event),
			// Found by the English names too.
			searchAlso: [r.eventSession.event.titleEn, r.eventSession.titleEn],
			seatingId: r.eventSessionId,
			sessionTitle: adminSeatingTitle(r.eventSession, { timeZone: r.eventSession.event.timeZone }),
			titled: hasOwnTitle(r.eventSession),
			timeZone: r.eventSession.event.timeZone,
			sessionStartTime: r.eventSession.startTime.toISOString(),
			paymentStatus: r.payment?.status || (r.giftCardAmount > 0 ? 'gift_card' : 'none'),
			isComp: r.isComp,
			origin: r.origin,
			balanceSettledAt: r.balanceSettledAt?.toISOString() ?? null,
			balanceSettledAmount: r.balanceSettledAmount,
			giftCardPaidAtDoor: r.giftCardPaidAtDoor,
			arrived: arrived.get(r.id) ?? 0,
			// Dietary Requirements (issue 041): Admins only.
			dietaryRequirements: r.dietaryRequirements
		})),
		searchQuery,
	};
};

import { shownGuestName } from '#lib/utils/erased-guest.ts';
import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, MOCK_RESERVATIONS } from '#lib/mock-data.ts';
import type { PageServerLoad } from './$types';
import { adminSeatingTitle, hasOwnTitle } from '#lib/utils/seating-title.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { sumByCurrency, type CurrencyAmount } from '#lib/utils/analytics.ts';
import { lastDays } from '#lib/utils/sales-days.ts';
import { toHandleCounts } from '#lib/server/services/to-handle.ts';
import { countNewDemandes } from '#lib/server/services/contact.ts';

interface RecentBooking {
	id: string;
	guestName: string;
	eventTitle: string;
	sessionTitle: string;
	quantity: number;
	totalAmount: number;
	currency: string;
	confirmedAt: string;
}

interface UpcomingSession {
	id: string;
	eventId: string;
	eventTitle: string;
	sessionTitle: string;
	/** Without a title of its own, the name already says the Day and hour. */
	titled: boolean;
	startTime: string;
	/** The Event's clock, which the start is read on. */
	timeZone: string;
	/** Null on a Seating without a limit (ADR 0009). */
	totalCapacity: number | null;
	/** Seats held by pending, processing and confirmed Reservations. */
	reservedSeats: number;
	/** Price per seat from the Seating's Service; null while not set. */
	priceAmount: number | null;
	currency: string;
}

interface DashboardStats {
	/** The full price of the Reservations confirmed in the last 7 days. */
	bookedThisWeek: CurrencyAmount[];
	/** Of that, what was paid online, less what was given back. */
	paidOnlineThisWeek: CurrencyAmount[];
	ticketsThisWeek: number;
	upcomingSessionsCount: number;
	pendingReservationsCount: number;
}

async function getMockDashboardData() {
	const now = new Date();
	const { since } = lastDays(7, now);

	const recentConfirmed = MOCK_RESERVATIONS.filter(
		(r) => r.status === 'confirmed' && r.confirmedAt && new Date(r.confirmedAt) >= since
	);
	const bookedThisWeek = sumByCurrency(recentConfirmed, (r) => r.totalAmount);
	const { mockPayments } = await import('#lib/server/services/analytics.ts');
	const confirmedIds = new Set<string>(recentConfirmed.map((r) => r.id));
	const paidOnlineThisWeek = sumByCurrency(
		mockPayments(null).filter((payment) => confirmedIds.has(payment.reservationId)),
		(payment) => payment.received - payment.givenBack
	);
	const ticketsThisWeek = recentConfirmed.reduce((sum, r) => sum + r.quantity, 0);

	const upcomingAll = MOCK_SESSIONS.filter((s) => new Date(s.startTime) > now && s.published);
	const upcomingSessionsCount = upcomingAll.length;

	const pendingReservationsCount = MOCK_RESERVATIONS.filter(
		(r) => r.status === 'pending' || r.status === 'processing'
	).length;

	const confirmedReservations = MOCK_RESERVATIONS.filter(
		(r) => r.status === 'confirmed' && r.confirmedAt
	)
		.sort((a, b) => new Date(b.confirmedAt!).getTime() - new Date(a.confirmedAt!).getTime())
		.slice(0, 5);

	const recentBookings: RecentBooking[] = confirmedReservations.map((r) => {
		const session = MOCK_SESSIONS.find((s) => s.id === r.eventSessionId);
		const event = session ? MOCK_EVENTS.find((e) => e.id === session.eventId) : null;
		return {
			id: r.id,
			guestName: shownGuestName(r.guestName),
			eventTitle: adminEventTitle(event ?? {}),
			sessionTitle: session ? adminSeatingTitle(session, { timeZone: event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE }) : '',
			quantity: r.quantity,
			totalAmount: r.totalAmount,
			currency: r.currency,
			confirmedAt: r.confirmedAt!
		};
	});

	const upcomingSessions: UpcomingSession[] = upcomingAll
		.sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())
		.slice(0, 3)
		.map((s) => {
			const event = MOCK_EVENTS.find((e) => e.id === s.eventId);
			return {
				id: s.id,
				eventId: s.eventId,
				eventTitle: adminEventTitle(event ?? {}),
				sessionTitle: adminSeatingTitle(s, { timeZone: event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE }),
				titled: hasOwnTitle(s),
				startTime: new Date(s.startTime).toISOString(),
				timeZone: event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE,
				totalCapacity: s.totalCapacity,
				reservedSeats: s.totalCapacity - s.availableCapacity,
				priceAmount: s.priceAmount,
				currency: s.currency
			};
		});

	return {
		stats: { bookedThisWeek, paidOnlineThisWeek, ticketsThisWeek, upcomingSessionsCount, pendingReservationsCount },
		recentBookings,
		upcomingSessions
	};
}

async function getDbDashboardData() {
	const { db } = await import('#lib/server/db/index.ts');
	const { reservations, eventSessions } = await import('#lib/server/db/schema.ts');
	const { keptOf, onlinePayments } = await import('#lib/server/services/event-money.ts');
	const { eq, and, gte, gt, or, desc, asc, inArray, sql } = await import('drizzle-orm');

	const now = new Date();
	const { since } = lastDays(7, now);

	const recentConfirmed = await db.query.reservations.findMany({
		where: and(eq(reservations.status, 'confirmed'), gte(reservations.confirmedAt, since))
	});
	const bookedThisWeek = sumByCurrency(recentConfirmed, (r) => r.totalAmount);
	const paidOnlineThisWeek = sumByCurrency(
		await onlinePayments({ reservationIds: recentConfirmed.map((r) => r.id) }),
		keptOf
	);
	const ticketsThisWeek = recentConfirmed.reduce((sum, r) => sum + r.quantity, 0);

	const upcomingAll = await db.query.eventSessions.findMany({
		where: and(eq(eventSessions.published, true), gt(eventSessions.startTime, now))
	});
	const upcomingSessionsCount = upcomingAll.length;

	const pendingList = await db.query.reservations.findMany({
		where: or(eq(reservations.status, 'pending'), eq(reservations.status, 'processing'))
	});
	const pendingReservationsCount = pendingList.length;

	const recentConfirmedDetailed = await db.query.reservations.findMany({
		where: eq(reservations.status, 'confirmed'),
		orderBy: [desc(reservations.confirmedAt)],
		limit: 5,
		with: {
			eventSession: {
				with: {
					event: { columns: { id: true, titleEn: true, titleFr: true, timeZone: true } }
				}
			}
		}
	});

	const recentBookings: RecentBooking[] = recentConfirmedDetailed.map((r) => ({
		id: r.id,
		guestName: shownGuestName(r.guestName),
		eventTitle: adminEventTitle(r.eventSession?.event ?? {}),
		sessionTitle: r.eventSession ? adminSeatingTitle(r.eventSession, { timeZone: r.eventSession.event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE }) : '',
		quantity: r.quantity,
		totalAmount: r.totalAmount,
		currency: r.currency,
		confirmedAt: r.confirmedAt?.toISOString() ?? r.createdAt.toISOString()
	}));

	const upcomingDetailed = await db.query.eventSessions.findMany({
		where: and(eq(eventSessions.published, true), gt(eventSessions.startTime, now)),
		orderBy: [asc(eventSessions.startTime)],
		limit: 3,
		with: {
			event: { columns: { id: true, titleEn: true, titleFr: true, timeZone: true } }
		}
	});

	const { getSeatingPrices } = await import('#lib/server/services/service-pricing.ts');
	const upcomingPrices = await getSeatingPrices(upcomingDetailed.map((s: (typeof upcomingDetailed)[number]) => s.id));

	// Counted from the Reservations: a Seating without a limit keeps no
	// available count to subtract from.
	const upcomingIds = upcomingDetailed.map((s: (typeof upcomingDetailed)[number]) => s.id);
	const reservedRows: { sessionId: string; seats: number }[] = upcomingIds.length > 0
		? await db.select({
				sessionId: reservations.eventSessionId,
				seats: sql<number>`(coalesce(sum(${reservations.quantity}), 0))::int`,
			})
			.from(reservations)
			.where(and(
				inArray(reservations.eventSessionId, upcomingIds),
				inArray(reservations.status, ['pending', 'processing', 'confirmed'])
			))
			.groupBy(reservations.eventSessionId)
		: [];
	const reservedBySession = new Map(reservedRows.map((row) => [row.sessionId, row.seats]));

	const upcomingSessions: UpcomingSession[] = upcomingDetailed.map((s) => {
		const event = (s as typeof s & { event: { titleEn: string | null; titleFr: string | null; timeZone: string } | null }).event;
		const timeZone = event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE;
		return {
			id: s.id,
			eventId: s.eventId,
			eventTitle: adminEventTitle(event ?? {}),
			sessionTitle: adminSeatingTitle(s, { timeZone }),
			titled: hasOwnTitle(s),
			startTime: s.startTime.toISOString(),
			timeZone,
			totalCapacity: s.totalCapacity,
			reservedSeats: reservedBySession.get(s.id) ?? 0,
			priceAmount: upcomingPrices.get(s.id)?.amount ?? null,
			currency: upcomingPrices.get(s.id)?.currency ?? 'EUR'
		};
	});

	return {
		stats: { bookedThisWeek, paidOnlineThisWeek, ticketsThisWeek, upcomingSessionsCount, pendingReservationsCount },
		recentBookings,
		upcomingSessions
	};
}

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const dashboard = env.USE_MOCK_DATA
		? await getMockDashboardData()
		: await getDbDashboardData();

	// Issue 042: the alerts block shows only when there is at least one, or when nobody can tell.
	const moneyAlerts = await toHandleCounts().catch(() => null);
	const newDemandes = await countNewDemandes().catch(() => 0);

	return { ...dashboard, moneyAlerts, newDemandes };
};

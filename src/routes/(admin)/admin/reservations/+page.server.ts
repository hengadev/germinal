import { shownGuestName } from '#lib/utils/erased-guest.ts';
import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, MOCK_RESERVATIONS } from '#lib/mock-data.ts';
import type { PageServerLoad } from './$types';
import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { adminSeatingTitle, hasOwnTitle } from '#lib/utils/seating-title.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { hourOf, wholeHours } from '#lib/utils/french-dates.ts';
import {
	arrangeReservations,
	bookedDay,
	dayGroups,
	mealTime,
	pageOf,
	type ArrangedReservation,
	type ReservationQuery
} from '#lib/utils/reservation-arrange.ts';

/** The page of the list that the address asks for. */
function arranged(rows: ArrangedReservation[], url: URL, now: Date) {
	const given = (name: string) => url.searchParams.get(name);
	const query: ReservationQuery = { search: given('q'), status: given('status'), seating: given('seating'), sort: given('sort') };
	const { matched, ...list } = arrangeReservations(rows, query, now);
	const { rows: shown, page, pageCount } = pageOf(matched, Number(given('page') ?? 1));
	// The days of this page, each with the count of all that matches.
	const days = dayGroups(matched, list.filters, now);
	const dayOf = new Map(shown.map((row) => [row.id, days?.keyOf(row) ?? null]));
	const groups = Object.fromEntries([...new Set(dayOf.values())].flatMap((key) => (key && days ? [[key, days.groups[key]]] : [])));
	return { shown, dayOf, groups, found: matched.length, page, pageCount, ...list };
}

export const load: PageServerLoad = async ({ locals, url }) => {
	// Carries Dietary Requirements (health data, issue 041): Admins only.
	requireAdmin(locals);
	const now = new Date();
	if (env.USE_MOCK_DATA) {
		// Mock mode - join reservations with sessions to get derived fields
		const rows = MOCK_RESERVATIONS.map((r) => {
			const session = MOCK_SESSIONS.find((s) => s.id === r.eventSessionId);
			const event = MOCK_EVENTS.find((e) => e.id === session?.eventId);
			const timeZone = event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE;
			const sessionTitle = session && event ? adminSeatingTitle(session, { timeZone }) : '';
			// Mock rows carry no Deposit/Balance split: balance-due.ts treats
			// them as paid in full online (Deposit = total, Balance = 0).
			const extra = r as { depositAmount?: number; balanceAmount?: number; isComp?: boolean; origin?: 'online' | 'staff' | 'walk_in'; dietaryRequirements?: string | null };
			return {
				...r,
				depositAmount: extra.depositAmount ?? null,
				balanceAmount: extra.balanceAmount ?? null,
				isComp: extra.isComp ?? false,
				origin: extra.origin ?? 'online',
				dietaryRequirements: extra.dietaryRequirements ?? null,
				createdAt: new Date(r.createdAt),
				seatingId: r.eventSessionId,
				sessionTitle,
				seatingTitle: session && hasOwnTitle(session) ? sessionTitle : '',
				startTime: new Date(session?.startTime ?? r.createdAt),
				endTime: new Date(session?.endTime ?? session?.startTime ?? r.createdAt),
				timeZone,
				eventTitle: adminEventTitle(event ?? {}),
				searchAlso: [event?.titleEn, session?.titleEn],
				balanceSettledAmount: 0,
				giftCardPaidAtDoor: 0
			};
		});
		const { shown, dayOf, ...list } = arranged(rows, url, now);
		return {
			...list,
			reservations: shown.map((row) => {
				const r = row as (typeof rows)[number];
				return {
					...listed(r, now, dayOf.get(r.id) ?? null),
					paymentStatus: r.paymentStatus,
					balanceSettledAt: null as string | null,
					arrived: 0
				};
			})
		};
	}

	const { reservationsToArrange, reservationsInOrder } = await import('#lib/server/services/reservation-list.ts');
	const { arrivedByReservation } = await import('#lib/server/services/check-ins.ts');

	const narrow = await reservationsToArrange();
	const { shown, dayOf, ...list } = arranged(narrow, url, now);
	const ids = shown.map((row) => row.id);
	const [whole, arrived] = await Promise.all([reservationsInOrder(ids), arrivedByReservation(ids)]);
	const byId = new Map(shown.map((row) => [row.id, row]));

	return {
		...list,
		reservations: whole.map((r: (typeof whole)[number]) => ({
			...listed({ ...byId.get(r.id)!, ...r }, now, dayOf.get(r.id) ?? null),
			paymentStatus: r.payment?.status || (r.giftCardAmount > 0 ? 'gift_card' : 'none'),
			balanceSettledAt: r.balanceSettledAt?.toISOString() ?? null,
			arrived: arrived.get(r.id) ?? 0
		}))
	};
};

interface Listed {
	id: string;
	guestName: string;
	guestEmail: string | null;
	quantity: number;
	totalAmount: number;
	balanceAmount?: number | null;
	balanceSettledAmount: number | null | undefined;
	giftCardPaidAtDoor: number | null | undefined;
	currency: string;
	status: string;
	isComp?: boolean | null;
	origin: string;
	dietaryRequirements: string | null;
	createdAt: Date;
	startTime: Date;
	timeZone: string;
	seatingTitle: string;
	eventTitle?: string;
}

/** What a row and a card show of a Reservation. */
function listed(r: Listed, now: Date, day: string | null) {
	return {
		id: r.id,
		guestName: shownGuestName(r.guestName),
		guestEmail: r.guestEmail,
		quantity: r.quantity,
		totalAmount: r.totalAmount,
		balanceAmount: r.balanceAmount,
		balanceSettledAmount: r.balanceSettledAmount,
		giftCardPaidAtDoor: r.giftCardPaidAtDoor,
		currency: r.currency,
		status: r.status,
		isComp: r.isComp,
		origin: r.origin,
		// Dietary Requirements (issue 041): Admins only.
		dietaryRequirements: r.dietaryRequirements,
		eventTitle: r.eventTitle ?? '',
		/** « mar. 29 déc. · 19 h 00 · Premier service ». */
		meal: wholeHours([mealTime(r.startTime, r.timeZone, now), r.seatingTitle].filter(Boolean).join(' · ')),
		/** « mar. 29 déc. · 19 h 00 », for a row that stands under no day, or under the day of its booking. */
		mealTime: wholeHours(mealTime(r.startTime, r.timeZone, now)),
		/** « Premier service », or '' for a Seating without a title of its own. */
		seatingTitle: r.seatingTitle,
		/** The day it stands under in the list, or null where the list has none. */
		day,
		/** « 19 h 00 », for a row under the day of its meal. */
		hour: wholeHours(hourOf(r.startTime, r.timeZone)),
		bookedOn: bookedDay(r.createdAt, now),
		createdAt: r.createdAt.toISOString()
	};
}

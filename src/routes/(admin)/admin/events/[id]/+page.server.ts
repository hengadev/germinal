import { shownGuestName } from '#lib/utils/erased-guest.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import { fail, error, isActionFailure } from '@sveltejs/kit';
import { logger } from '#lib/server/logger.ts';
import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS, MOCK_RESERVATIONS, MOCK_TALENTS } from '#lib/mock-data.ts';
import {
	DEFAULT_SERVICE_DURATION_MINUTES,
	formatSeatingOverlapWarning,
	changeEventTimeZone,
	loadSeatingsEditor,
	parsePickedDays,
	parseSeatingsPayload,
	parseVenueCapacity,
	pickedDaysErrorMessage,
	getEventTimeZone,
	saveBookingWindow,
	saveEventSchedule,
	saveServiceSeatings,
	ScheduleSaveRefusedError,
	seatingsPayloadErrorMessage,
	TIME_ZONE_ERROR_MESSAGE,
	VENUE_CAPACITY_ERROR_MESSAGE,
	type ParsedServiceSeatings,
	type PickedServiceDay,
} from '#lib/server/services/event-schedule.ts';
import { clockOf, dayOf, DEFAULT_EVENT_TIME_ZONE, isValidTimeZone, listTimeZones, serviceKindOf, wallClockToInstant } from '#lib/utils/event-time.ts';
import { AMOUNT_REFUSAL, formatCurrency, parseAmountInput } from '#lib/utils/currency.ts';
import { readPercent } from '#lib/utils/promo-code.ts';
import { BOOKING_WINDOW_ERROR_FIELDS, BOOKING_WINDOW_ERROR_MESSAGES, parseBookingWindow, readWallClock } from '#lib/utils/booking-window.ts';
import { parseServiceRefs, resolveServiceRefs, serviceKey } from '#lib/server/services/new-event-schedule.ts';
import {
	EVENT_TEXT_FIELDS,
	readAskDietaryRequirements,
	readEventTextFields,
	readThankYouFields,
	thankYouRefusals,
	type EventTextFields,
} from '#lib/server/services/event-draft.ts';
import { fillEnglish } from '#lib/server/services/event-translation.ts';
import { isPortfolioOnly } from '#lib/utils/event-access.ts';
import { adminSeatingTitle, hasOwnTitle } from '#lib/utils/seating-title.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { fillProgrammeEnglish } from '#lib/server/services/programme-translation.ts';
import { translateExtras, translatePricing, type StoredPricingText } from '#lib/server/services/pricing-translation.ts';
import { translateSeatings } from '#lib/server/services/seating-translation.ts';
import { isTwilioEnabled } from '#lib/server/services/sms.ts';
import { getTranslator, isTranslationEnabled } from '#lib/server/services/translator.ts';
import type { PricingPayload } from '#lib/types/pricing-editor.ts';
import type { EditorService } from '#lib/types/seatings-editor.ts';
import type { PricingEditorData } from '#lib/types/pricing-editor.ts';
import { depositRuleOf } from '#lib/utils/pricing.ts';
import { refundPolicyOf } from '#lib/utils/refund-policy.ts';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { giftCardPaidAtDoor } from '#lib/server/services/door-payments.ts';
import { KNOWN_CHANGE_FIELD } from '#lib/utils/editor-save-form.ts';
import { canBeSpotlight, canJoinPortfolio, parseVisibility } from '#lib/utils/event-access.ts';

const SPOTLIGHT_REQUIRES_PUBLIC_MESSAGE = 'Seul un événement Public peut être mis en avant (Spotlight).';
const PORTFOLIO_REQUIRES_OVER_MESSAGE =
	'Un événement ne rejoint le Portfolio qu’une fois sa dernière séance commencée.';
const TRANSLATION_FAILED_MESSAGE =
	'Modifications enregistrées, mais la traduction anglaise a échoué : elle sera retentée au prochain enregistrement.';

/** The Event's saved text fields, which the generated English is checked
 * against (see event-translation.ts). */
async function storedEventText(eventId: string): Promise<EventTextFields> {
	const event = env.USE_MOCK_DATA
		? MOCK_EVENTS.find((e) => e.id === eventId)
		: await (await import('#lib/server/services/events.ts')).getEventById(eventId, { withInternalNotes: true }).catch(() => undefined);
	if (!event) return {};
	const record = event as unknown as Record<string, string | null | undefined>;
	return Object.fromEntries(EVENT_TEXT_FIELDS.map((field) => [field, record[field] ?? null]));
}

/**
 * When the Event's last Seating starts — what Event access needs to decide
 * whether it may join the Portfolio (issue 044). Mock mode has no Seatings
 * table: its Sessions stand in for them.
 */
async function lastSeatingStart(eventId: string): Promise<Date | null> {
	if (env.USE_MOCK_DATA) {
		const starts = MOCK_SESSIONS.filter((s) => s.eventId === eventId).map((s) => s.startTime.getTime());
		return starts.length > 0 ? new Date(Math.max(...starts)) : null;
	}
	const { db } = await import('#lib/server/db/index.ts');
	const { lastSeatingStartOf } = await import('#lib/server/services/event-access.ts');
	return lastSeatingStartOf(db, eventId);
}

/** Whether the Event is still a Draft: a Draft may drop all its Days (ADR 0010). */
async function isDraft(eventId: string): Promise<boolean> {
	const event = env.USE_MOCK_DATA
		? MOCK_EVENTS.find((e) => e.id === eventId)
		: await (await import('#lib/server/services/events.ts')).getEventById(eventId).catch(() => undefined);
	return event?.visibility === 'draft';
}

/**
 * The Event's Days with their lunch/dinner Services, ordered by date then
 * meal — the shape the admin Days picker is seeded with.
 */
async function loadScheduleDays(eventId: string): Promise<PickedServiceDay[]> {
	const { db } = await import('#lib/server/db/index.ts');
	const { eventDays, eventServices } = await import('#lib/server/db/schema.ts');
	const { eq } = await import('drizzle-orm');

	const rows = await db
		.select({ date: eventDays.date, kind: eventServices.kind })
		.from(eventDays)
		.innerJoin(eventServices, eq(eventServices.dayId, eventDays.id))
		.where(eq(eventDays.eventId, eventId))
		.orderBy(eventDays.date, eventServices.kind);

	const days: PickedServiceDay[] = [];
	for (const row of rows) {
		const date = typeof row.date === 'string' ? row.date : String(row.date).slice(0, 10);
		const current = days.find((day) => day.date === date);
		if (current) {
			current.kinds.push(row.kind);
		} else {
			days.push({ date, kinds: [row.kind] });
		}
	}
	return days;
}

/**
 * Save the Time Zone picked in the Lieu section (ADR 0006), before the rest
 * of the Event: a change keeps the Seatings' typed times and is refused
 * once any Seating has a Reservation. Returns the failure to answer with,
 * or null when there is nothing to refuse. An absent field leaves it as is.
 */
async function applyTimeZone(eventId: string, raw: FormDataEntryValue | null) {
	if (raw === null) return null;
	const timeZone = String(raw).trim();
	if (!isValidTimeZone(timeZone)) {
		return fail(400, { error: TIME_ZONE_ERROR_MESSAGE, fields: ['timeZone'] });
	}
	if (env.USE_MOCK_DATA) {
		const mock = MOCK_EVENTS.find((e) => e.id === eventId);
		if (mock) mock.timeZone = timeZone;
		return null;
	}
	try {
		await changeEventTimeZone(eventId, timeZone);
	} catch (refusal) {
		if (refusal instanceof ScheduleSaveRefusedError) {
			// The refused change is the zone's own (issue 017).
			return fail(400, { error: refusal.message, fields: ['timeZone'] });
		}
		throw refusal;
	}
	return null;
}

/** « Dates & séances » with its English generated from the French (DeepL). */
async function englishSeatings(services: ParsedServiceSeatings[], stored: EditorService[] | null, eventId: string) {
	const english = await translateSeatings(services, stored, getTranslator());
	if (english.translationFailed) {
		logger.error({ err: english.error, eventId }, 'Seatings English translation failed');
	}
	return english;
}

/** « Menus & tarifs » with its English generated from the French (DeepL). */
async function englishPricing(payload: PricingPayload, stored: StoredPricingText | null, eventId: string) {
	const english = await translatePricing(payload, stored, getTranslator());
	if (english.translationFailed) {
		logger.error({ err: english.error, eventId }, 'Pricing English translation failed');
	}
	return english;
}

const otherSpotlightTitle = (other: { titleFr?: string | null; titleEn?: string | null } | null | undefined) =>
	other ? adminEventTitle(other) : null;

export const load: PageServerLoad = async ({ params, locals }) => {
	requireAdmin(locals);
	const { id } = params;

	if (env.USE_MOCK_DATA) {
		// Mock mode - find event in mock data
		const event = MOCK_EVENTS.find((e: typeof MOCK_EVENTS[number]) => e.id === id);

		if (!event) {
			throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
		}

		// Mock sessions - return sessions for this event with consistent structure
		const sessions = MOCK_SESSIONS
			.filter(s => s.eventId === id)
			.map(s => ({
				id: s.id,
				titleEn: (s as any).titleEn || s.title,
				titleFr: (s as any).titleFr || s.title,
				descriptionEn: (s as any).descriptionEn ?? null,
				descriptionFr: (s as any).descriptionFr ?? null,
				startTime: s.startTime.toISOString(),
				endTime: s.endTime.toISOString(),
				totalCapacity: s.totalCapacity,
				availableCapacity: s.availableCapacity,
				published: s.published,
				allowWaitlist: s.allowWaitlist,
				badgeType: (s as any).badgeType || 'none',
				reservationCount: MOCK_RESERVATIONS.filter(r => r.eventSessionId === s.id).length
			}));

		// Mock reservations - filter by session IDs that belong to this event
		const sessionIds = sessions.map(s => s.id);
		const reservations = MOCK_RESERVATIONS
			.filter(r => sessionIds.includes(r.eventSessionId))
			.map(r => {
				const session = MOCK_SESSIONS.find(s => s.id === r.eventSessionId);
				const evt = MOCK_EVENTS.find(e => e.id === session?.eventId);
				return {
					id: r.id,
					guestName: shownGuestName(r.guestName),
					guestEmail: r.guestEmail,
					guestPhone: r.guestPhone,
					quantity: r.quantity,
					totalAmount: r.totalAmount,
					depositAmount: (r as { depositAmount?: number }).depositAmount ?? null,
					balanceAmount: (r as { balanceAmount?: number }).balanceAmount ?? null,
					currency: r.currency,
					status: r.status,
					createdAt: r.createdAt,
					confirmedAt: r.confirmedAt,
					eventTitle: adminEventTitle(evt ?? {}),
					searchAlso: [evt?.titleEn, session?.titleEn],
					seatingId: r.eventSessionId,
					sessionTitle: session ? adminSeatingTitle(session, { timeZone: event.timeZone }) : '',
					titled: Boolean(session) && hasOwnTitle(session!),
					sessionStartTime: session?.startTime?.toISOString() || '',
					paymentStatus: r.paymentStatus,
					isComp: (r as { isComp?: boolean }).isComp ?? false,
					origin: ((r as { origin?: 'online' | 'staff' | 'walk_in' }).origin ?? 'online'),
					balanceSettledAt: null as string | null,
					balanceSettledAmount: 0,
					giftCardPaidAtDoor: 0,
					arrived: 0,
					dietaryRequirements: (r as { dietaryRequirements?: string | null }).dietaryRequirements ?? null
				};
			});

		const talents = MOCK_TALENTS.map(t => ({ id: t.id, firstName: t.firstName, lastName: t.lastName }));

		// Mock mode has no Days table: derive them from the mock Seatings,
		// on the Event's clock (same rule as the DB, ADR 0006).
		const zone = event.timeZone;
		const daysMap = new Map<string, PickedServiceDay>();
		for (const session of MOCK_SESSIONS.filter(s => s.eventId === id)) {
			const date = dayOf(session.startTime, zone);
			const kind = serviceKindOf(session.startTime, zone);
			const day = daysMap.get(date) ?? { date, kinds: [] as ('lunch' | 'dinner')[] };
			if (!day.kinds.includes(kind)) day.kinds.push(kind);
			daysMap.set(date, day);
		}
		const days = [...daysMap.values()].sort((a, b) => a.date.localeCompare(b.date));

		// Mock Venue Capacity: the largest mock Seating capacity, as the
		// 0020 migration backfills it; the others count as overrides.
		const venueCapacity = sessions.length > 0
			? Math.max(...sessions.map((session) => session.totalCapacity))
			: null;

		// Mock Seatings editor: one synthetic Service per Day and meal.
		const clock = (instant: Date) => clockOf(instant, zone);
		const schedule: EditorService[] = days.flatMap((day, dayIndex) => (['lunch', 'dinner'] as const).filter((kind) => day.kinds.includes(kind)).map((kind, kindIndex) => ({
			serviceId: `00000000-0000-4000-8000-${String(dayIndex * 2 + kindIndex).padStart(12, '0')}`,
			date: day.date,
			kind,
			defaultDurationMinutes: DEFAULT_SERVICE_DURATION_MINUTES[kind],
			seatings: sessions
				.filter((session) =>
					dayOf(session.startTime, zone) === day.date &&
					serviceKindOf(session.startTime, zone) === kind)
				.map((session) => ({
					id: session.id,
					start: clock(new Date(session.startTime)),
					end: clock(new Date(session.endTime)),
					titleEn: session.titleEn ?? null,
					titleFr: session.titleFr ?? null,
					descriptionEn: session.descriptionEn,
					descriptionFr: session.descriptionFr,
					totalCapacity: session.totalCapacity,
					availableCapacity: session.availableCapacity,
					capacityOverridden: session.totalCapacity !== venueCapacity,
					published: session.published,
					allowWaitlist: session.allowWaitlist,
					badgeType: session.badgeType,
					reservationCount: session.reservationCount,
					heldSeats: session.totalCapacity - session.availableCapacity,
				})),
		})));

		// Mock « Menus & tarifs »: no Menu yet; each synthetic Service is
		// priced like its first mock Seating, in that Seating's currency.
		const pricing: PricingEditorData = {
			menus: [],
			currency: MOCK_SESSIONS.find((session) => session.eventId === id)?.currency ?? 'EUR',
			currencyLocked: reservations.length > 0,
			services: schedule.map((service) => {
				const first = MOCK_SESSIONS.find((session) => session.id === service.seatings[0]?.id);
				return {
					serviceId: service.serviceId,
					date: service.date,
					kind: service.kind,
					menuId: null,
					drinkCardId: null,
					priceAmount: first?.priceAmount ?? null,
					seatingCount: service.seatings.length,
					legacySeatings: [],
				};
			}),
			deposit: depositRuleOf(event),
			refundPolicy: refundPolicyOf(event),
		};

		// When the Event's last Seating starts (issue 044): what decides
		// whether it may join the Portfolio. Mock mode has no Seatings table,
		// so its Sessions stand in for them.
		const seatingStarts = sessions.map((s) => new Date(s.startTime).getTime());
		const lastSeatingStart = seatingStarts.length > 0 ? new Date(Math.max(...seatingStarts)) : null;

		return { event, sessions, reservations, promoCodes: [], talents, days, schedule, venueCapacity, pricing, timeZones: listTimeZones(), timeZoneLocked: reservations.length > 0, hasReservations: reservations.length > 0, lastSeatingStart, englishAuto: isTranslationEnabled(), textMessages: isTwilioEnabled(), staffBrief: { general: null, roles: [] }, otherSpotlight: otherSpotlightTitle(MOCK_EVENTS.find((e) => e.isSpotlight && e.id !== id)) };
	}

	// Database mode - fetch from database
	const { getEventById, getOtherSpotlight } = await import('#lib/server/services/events.ts');
	const { getAllSessionsByEventId } = await import('#lib/server/services/event-sessions.ts');
	const { getPromoCodesForEvent } = await import('#lib/server/services/promo-codes.ts');
	const { db } = await import('#lib/server/db/index.ts');
	const { reservations } = await import('#lib/server/db/schema.ts');
	const { desc, eq, inArray } = await import('drizzle-orm');

	try {
		// The admin editor is the one place Internal Notes are read (issue 039).
		const event = await getEventById(id, { withInternalNotes: true });
		const sessionsData = await getAllSessionsByEventId(id);
		const promoCodes = await getPromoCodesForEvent(id);

		// Get session IDs for reservation filtering
		const sessionIds = sessionsData.map((s: typeof sessionsData[number]) => s.id);

		// Get all reservations for this event (through sessions)
		const reservationsData = sessionIds.length > 0
			? await db.query.reservations.findMany({
				where: inArray(reservations.eventSessionId, sessionIds),
				orderBy: [desc(reservations.createdAt)],
				extras: { giftCardPaidAtDoor: giftCardPaidAtDoor.as('gift_card_paid_at_door') },
				with: {
					eventSession: {
						columns: {
							id: true,
							titleEn: true,
							titleFr: true,
							startTime: true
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
			})
			: [];

		// Load talents for collaborator selector
		const { getAllTalents } = await import('#lib/server/services/talents.ts');
		const talentsData = await getAllTalents({ publishedOnly: false, limit: 1000 });
		const talents = talentsData.data.map((t: typeof talentsData.data[number]) => ({ id: t.id, firstName: t.firstName, lastName: t.lastName }));

		const days = await loadScheduleDays(id);
		const { dietaryRoleNames } = await import('#lib/server/services/staff-roles.ts');
		const dietaryRoles = await dietaryRoleNames();
		const schedule = await loadSeatingsEditor(id);
		const { loadPricingEditor } = await import('#lib/server/services/service-pricing.ts');
		const pricing = await loadPricingEditor(id);
		// The Event's extras (issue 067) live in the same « Menus & tarifs » tab.
		const { loadExtrasEditor } = await import('#lib/server/services/event-extras.ts');
		pricing.extras = await loadExtrasEditor(id);

		// When the Event's last Seating starts (issue 044): what decides
		// whether it may join the Portfolio. Its Seatings are already loaded.
		const seatingStarts = sessionsData.map((s: typeof sessionsData[number]) => s.startTime.getTime());
		const lastSeatingStart = seatingStarts.length > 0 ? new Date(Math.max(...seatingStarts)) : null;

		// Arrivals (issue 023): guests already in, for the Réservations tab.
		const { arrivedByReservation } = await import('#lib/server/services/check-ins.ts');
		const arrived = await arrivedByReservation(reservationsData.map((r: typeof reservationsData[number]) => r.id));

		// Attendance (issue 024, now the « Bilan » tab of issue 057): each
		// Seating's counts, loaded for every Event — provisional before the
		// last Seating's end time has passed, final after.
		const seatingEnds = sessionsData.map((s: typeof sessionsData[number]) => s.endTime.getTime());
		const lastSeatingEnd = seatingEnds.length > 0 ? new Date(Math.max(...seatingEnds)) : null;
		const { getEventAttendance, isEventOver } = await import('#lib/server/services/attendance.ts');
		const { getEventMoney } = await import('#lib/server/services/event-money.ts');
		const over = isEventOver(lastSeatingEnd, new Date());
		// Before the Event is over, a Seating still to come has no No-shows yet.
		const now = new Date();
		const endById = new Map(sessionsData.map((s: typeof sessionsData[number]) => [s.id, s.endTime.getTime()]));
		const eventAttendance = await getEventAttendance(id);
		let noShows = 0;
		const attendance = {
			days: eventAttendance.days.map((d) => ({
				date: d.date,
				services: d.services.map((s) => ({
					kind: s.kind,
					seatings: s.seatings.map((se) => {
						const ended = (endById.get(se.id) ?? 0) <= now.getTime();
						const seatingNoShows = ended ? se.noShows : 0;
						noShows += seatingNoShows;
						return { ...se, noShows: seatingNoShows, startTime: se.startTime.toISOString() };
					})
				}))
			})),
			totals: { ...eventAttendance.totals, noShows }
		};

		// Who waits for one of its Seatings, said next to it.
		const { waitedAmong } = await import('#lib/server/services/waitlist-lines.ts');
		const waited = await waitedAmong(sessionIds);

		// The Event's money, per currency (issue 057).
		const money = await getEventMoney(id);

		return {
			event,
			attendance,
			waited,
			over,
			money,
			promoCodes,
			talents,
			days,
			schedule,
			dietaryRoles,
			pricing,
			venueCapacity: event.venueCapacity,
			sessions: sessionsData.map((s: typeof sessionsData[number]) => ({
				id: s.id,
				titleEn: s.titleEn,
				titleFr: s.titleFr,
				descriptionEn: s.descriptionEn,
				descriptionFr: s.descriptionFr,
				startTime: s.startTime.toISOString(),
				endTime: s.endTime.toISOString(),
				totalCapacity: s.totalCapacity,
				availableCapacity: s.availableCapacity,
				published: s.published,
				allowWaitlist: s.allowWaitlist,
				badgeType: s.badgeType,
				reservationCount: s.reservationCount
			})),
			reservations: reservationsData.map((r: typeof reservationsData[number]) => ({
				id: r.id,
				guestName: shownGuestName(r.guestName),
				guestEmail: r.guestEmail,
				guestPhone: r.guestPhone,
				quantity: r.quantity,
				totalAmount: r.totalAmount,
				depositAmount: r.depositAmount,
				balanceAmount: r.balanceAmount,
				currency: r.currency,
				status: r.status,
				createdAt: r.createdAt.toISOString(),
				confirmedAt: r.confirmedAt?.toISOString(),
				eventTitle: adminEventTitle(event),
				searchAlso: [event.titleEn, r.eventSession.titleEn],
				seatingId: r.eventSessionId,
				sessionTitle: adminSeatingTitle(r.eventSession, { timeZone: event.timeZone }),
				titled: hasOwnTitle(r.eventSession),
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
			eventStaff: [],
			tasks: [],
			allStaff: [],
			// Time Zone picker (Lieu): IANA zones; locked once any Seating
			// has a Reservation (ADR 0006).
			timeZones: listTimeZones(),
			timeZoneLocked: reservationsData.length > 0,
			hasReservations: reservationsData.length > 0,
			lastSeatingStart,
			// Making this Event the Spotlight takes the place from that one.
			otherSpotlight: otherSpotlightTitle(await getOtherSpotlight(id)),
			// The English is generated from the French on save (DeepL).
			englishAuto: isTranslationEnabled(),
			// Whether the team can be told by SMS (Team, Tasks).
			textMessages: isTwilioEnabled(),
			// Staff Brief (issue 032), written in the Équipe tab.
			staffBrief: await (await import('#lib/server/services/staff-brief.ts')).getEventBrief(id),
		};
	} catch (err) {
		if (err instanceof Error && err.message === 'Cet événement n’existe plus. Rechargez la page.') {
			throw error(404, 'Cet événement n’existe plus. Rechargez la page.');
		}
		throw err;
	}
};

async function setBookingsClosedFromEditor(formData: FormData, eventId: string, adminId: string, closed: boolean) {
	const seatingId = formData.get('seatingId');
	if (typeof seatingId !== 'string' || !isUuid(seatingId)) return fail(400, { error: 'Aucune séance choisie.' });
	const { setSeatingClosedByAdmin } = await import('#lib/server/services/admin-seating-closing.ts');
	const result = await setSeatingClosedByAdmin({ eventId, seatingId, closed, adminId });
	if (!result.ok) return fail(422, { error: result.error });
	return { success: result.message };
}

const editorActions: Actions = {
	// Save the staff Brief (issue 032): the general part plus one part
	// per Staff role assigned on the Event, written in the Équipe tab.
	saveBrief: async ({ request, params, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const general = formData.get('general');
		const roles: Record<string, string> = {};
		for (const [key, value] of formData.entries()) {
			if (key.startsWith('role_') && typeof value === 'string') {
				roles[key.slice('role_'.length)] = value;
			}
		}

		const { saveEventBrief, UnassignedRoleError } = await import(
			'#lib/server/services/staff-brief.ts'
		);
		try {
			await saveEventBrief(params.id, {
				general: typeof general === 'string' ? general : '',
				roles,
			});
			return { success: 'Brief enregistré.' };
		} catch (err) {
			if (err instanceof UnassignedRoleError) {
				return fail(400, {
					error: 'Un rôle du brief n’est plus dans l’équipe de cet événement. Rechargez la page.',
				});
			}
			logger.error({ err }, 'Error saving the event brief');
			return fail(500, { error: 'Échec de l’enregistrement du brief.' });
		}
	},

	// Save the Essentiel, Lieu or Programme tab: each posts only its own
	// fields, and only those change (ADR 0008 — nothing is required).
	updateEvent: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;

		const formData = await request.formData();
		// The English follows the French (DeepL), unless edited in this save.
		const stored = await storedEventText(id);
		const english = await fillEnglish(readEventTextFields(formData), stored, getTranslator());
		// The roles and time labels of the programme follow their French too.
		const programme = await fillProgrammeEnglish(english.fields, stored, getTranslator());
		const translationFailed = english.translationFailed || programme.translationFailed;
		if (translationFailed) {
			logger.error({ err: english.error ?? programme.error, eventId: id }, 'Event English translation failed');
		}
		const textFields = programme.value;
		const savedMessage = translationFailed ? TRANSLATION_FAILED_MESSAGE : 'Modifications enregistrées.';
		// A Draft's autosave shows no success toast, except for this warning.
		const translationWarning = translationFailed ? { translationFailed: true as const } : {};
		// The Dietary Requirements switch, from « Infos pratiques » (issue 041).
		const askDietaryRequirements = readAskDietaryRequirements(formData);
		let fields = askDietaryRequirements === undefined ? textFields : { ...textFields, askDietaryRequirements };

		// « Après l’événement » (054): the Thank-you fields, validated before
		// anything is saved — a message in one language at least when it is on,
		// and the link an http(s) URL.
		const thankYou = readThankYouFields(formData);
		if (thankYou) {
			const refused = thankYouRefusals(thankYou);
			if (refused.length > 0) {
				return fail(400, {
					error: 'Le remerciement exige un message dans au moins une langue, et un lien http(s).',
					fields: refused,
				});
			}
			fields = { ...fields, ...thankYou };
		}

		// The project tint (issue 085), saved with the Recap: empty removes
		// it, a #rrggbb value is stored lowercased, anything else is refused
		// before anything is saved.
		const tintRaw = formData.get('tintColor');
		const tintFields: { tintColor: string | null } | undefined = typeof tintRaw === 'string' ? { tintColor: null } : undefined;
		if (typeof tintRaw === 'string') {
			const tint = tintRaw.trim();
			if (tint !== '' && !/^#[0-9a-fA-F]{6}$/.test(tint)) {
				return fail(400, { error: 'La teinte doit être une couleur au format #rrggbb.', fields: ['tintColor'] });
			}
			tintFields!.tintColor = tint === '' ? null : tint.toLowerCase();
			fields = { ...fields, ...tintFields };
		}

		// Visibility, Spotlight and Portfolio are no longer posted here: they
		// belong to the « Publication » control and its own action below
		// (ADR 0010), so saving this tab can never publish the Event. The
		// action ignores them even if a stale form still posts them.

		const timeZoneRefused = await applyTimeZone(id, formData.get('timeZone'));
		if (timeZoneRefused) {
			return timeZoneRefused;
		}

		if (env.USE_MOCK_DATA) {
			// Mock mode - update in mock data array (not persisted)
			const eventIndex = MOCK_EVENTS.findIndex((e) => e.id === id);

			if (eventIndex === -1) {
				return fail(404, { error: 'Cet événement n’existe plus. Rechargez la page.' });
			}

			MOCK_EVENTS[eventIndex] = {
				...MOCK_EVENTS[eventIndex],
				...fields,
				updatedAt: new Date()
			} as typeof MOCK_EVENTS[number];

			return { success: `${savedMessage} (mode démo — non persistées)`, ...translationWarning };
		}

		// Database mode - use actual database functions
		const { updateEvent } = await import('#lib/server/services/events.ts');

		try {
			await updateEvent(id, fields);
			return { success: savedMessage, ...translationWarning };
		} catch (error) {
			const { SpotlightRequiresPublicError, PortfolioRequiresOverEventError } = await import('#lib/server/services/events.ts');
			if (error instanceof SpotlightRequiresPublicError) {
				return fail(400, { error: SPOTLIGHT_REQUIRES_PUBLIC_MESSAGE });
			}
			if (error instanceof PortfolioRequiresOverEventError) {
				return fail(400, { error: PORTFOLIO_REQUIRES_OVER_MESSAGE });
			}
			logger.error({ err: error }, 'Error updating event');
			return fail(500, { error: 'Échec de l’enregistrement de l’événement.' });
		}
	},

	// « Après l’événement » (054): preview the Thank-you as a Guest would
	// get it, in both languages, from what the form holds (saved or not).
	previewThankYou: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const thankYou = readThankYouFields(formData);
		if (!thankYou) return fail(400, { error: 'Champs du remerciement manquants.' });
		const refused = thankYouRefusals(thankYou);
		if (refused.length > 0) {
			return fail(400, {
				error: 'Le remerciement exige un message dans au moins une langue, et un lien http(s).',
				fields: refused,
			});
		}
		const event = env.USE_MOCK_DATA
			? MOCK_EVENTS.find((e) => e.id === params.id)
			: await (await import('#lib/server/services/events.ts')).getEventById(params.id).catch(() => undefined);
		const { generateThankYouTextTemplate } = await import('#lib/server/services/email.ts');
		const base = {
			guestEmail: 'invite@example.com',
			guestName: 'Camille',
			eventTitle: (event?.titleFr || event?.titleEn) ?? '',
			reservationId: 'preview',
		};
		return {
			success: 'Aperçu généré.',
			previewFr: generateThankYouTextTemplate({
				...base,
				locale: 'fr',
				message: thankYou.thankYouMessageFr || thankYou.thankYouMessageEn || '',
				linkUrl: thankYou.thankYouLinkUrl,
				linkLabel: thankYou.thankYouLinkLabelFr || thankYou.thankYouLinkLabelEn,
			}),
			previewEn: generateThankYouTextTemplate({
				...base,
				locale: 'en',
				message: thankYou.thankYouMessageEn || thankYou.thankYouMessageFr || '',
				linkUrl: thankYou.thankYouLinkUrl,
				linkLabel: thankYou.thankYouLinkLabelEn || thankYou.thankYouLinkLabelFr,
			}),
		};
	},

	// « M’envoyer un test » (054): queue the Thank-you, as the form holds
	// it, to the logged-in Admin’s address.
	testThankYou: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const admin = locals.user!;
		if (!admin.email) return fail(400, { error: 'Votre compte n’a pas d’adresse email.' });
		const formData = await request.formData();
		const thankYou = readThankYouFields(formData);
		if (!thankYou) return fail(400, { error: 'Champs du remerciement manquants.' });
		const refused = thankYouRefusals(thankYou);
		if (refused.length > 0) {
				return fail(400, {
					error: 'Le remerciement exige un message dans au moins une langue, et un lien http(s).',
					fields: refused,
				});
		}
		const event = env.USE_MOCK_DATA
			? MOCK_EVENTS.find((e) => e.id === params.id)
			: await (await import('#lib/server/services/events.ts')).getEventById(params.id).catch(() => undefined);
		const { sendThankYouEmail } = await import('#lib/server/services/email.ts');
		await sendThankYouEmail({
			guestEmail: admin.email,
			guestName: admin.email,
			eventTitle: (event?.titleFr || event?.titleEn) ?? '',
			message: thankYou.thankYouMessageFr || thankYou.thankYouMessageEn || '',
			linkUrl: thankYou.thankYouLinkUrl,
			linkLabel: thankYou.thankYouLinkLabelFr || thankYou.thankYouLinkLabelEn,
			reservationId: 'test',
			locale: 'fr',
		});
		return { success: 'Email de test mis en file d’attente pour votre adresse.' };
	},

	// Publication (ADR 0010): Visibility, Spotlight and Portfolio are saved
	// only here, from their own control in « Essentiel » and never with the
	// Event's text, so that no later autosave of a tab can ever publish an
	// Event. The rules and messages are those of the Essentiel save before:
	// only a Public Event can be the Spotlight (issue 032), an Event joins
	// the Portfolio only once its last Seating has started (issue 044) —
	// `updateEvent` repeats both on the database — and publishing itself is
	// never refused (ADR 0008): « À vérifier » warns, the Admin decides
	// (issue 038's confirmation lives in the control).
	updatePublication: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;

		const formData = await request.formData();
		const visibility = parseVisibility(formData.get('visibility'));
		if (!visibility) {
			return fail(400, { error: 'Visibilité invalide', fields: ['visibility'] });
		}
		const isSpotlight = formData.get('isSpotlight') === 'true';
		if (isSpotlight && !canBeSpotlight({ visibility })) {
			return fail(400, { error: SPOTLIGHT_REQUIRES_PUBLIC_MESSAGE, fields: ['isSpotlight'] });
		}
		const isPortfolio = formData.get('isPortfolio') === 'true';
		if (
			isPortfolio &&
			!canJoinPortfolio(
				{ visibility, isPortfolio, lastSeatingStart: await lastSeatingStart(id) },
				new Date()
			)
		) {
			return fail(400, { error: PORTFOLIO_REQUIRES_OVER_MESSAGE, fields: ['isPortfolio'] });
		}

		if (env.USE_MOCK_DATA) {
			const eventIndex = MOCK_EVENTS.findIndex((e) => e.id === id);
			if (eventIndex === -1) {
				return fail(404, { error: 'Cet événement n’existe plus. Rechargez la page.' });
			}
			// Only one Spotlight at a time: making an Event the Spotlight
			// takes it from the one that had it.
			if (isSpotlight) {
				MOCK_EVENTS.forEach(e => e.isSpotlight = false);
			}
			MOCK_EVENTS[eventIndex] = {
				...MOCK_EVENTS[eventIndex],
				visibility,
				isSpotlight,
				isPortfolio,
				updatedAt: new Date()
			} as typeof MOCK_EVENTS[number];
			return { success: 'Publication enregistrée (mode démo — non persistée)' };
		}

		// Taken off the site, the Event keeps its Reservations and nobody is told: the Admin
		// agrees to a number of them, and is asked again if it is no longer that one.
		const told = formData.get('reservationsTold');
		if (told !== null && visibility === 'draft') {
			const { countConfirmedToCome } = await import('#lib/server/services/event-sessions.ts');
			const count = await countConfirmedToCome(id);
			if (count > 0 && count !== Number(told)) {
				return fail(409, { error: 'Le nombre de réservations a changé.', reservations: count });
			}
		}

		const { updateEvent } = await import('#lib/server/services/events.ts');

		try {
			await updateEvent(id, { visibility, isSpotlight, isPortfolio }, { actorId: locals.user!.id });
			return { success: 'Publication enregistrée.' };
		} catch (error) {
			const { SpotlightRequiresPublicError, PortfolioRequiresOverEventError } = await import('#lib/server/services/events.ts');
			if (error instanceof SpotlightRequiresPublicError) {
				return fail(400, { error: SPOTLIGHT_REQUIRES_PUBLIC_MESSAGE, fields: ['isSpotlight'] });
			}
			if (error instanceof PortfolioRequiresOverEventError) {
				return fail(400, { error: PORTFOLIO_REQUIRES_OVER_MESSAGE, fields: ['isPortfolio'] });
			}
			logger.error({ err: error }, 'Error updating publication');
			return fail(500, { error: 'Échec de l’enregistrement de la publication.' });
		}
	},

	// Update media action (Visuels tab).
	updateMedia: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;

		const formData = await request.formData();
		const coverMediaId = formData.get('coverMediaId')?.toString() || null;
		const galleryMediaIdsRaw = formData.get('galleryMediaIds')?.toString() || null;
		// Issue 078: the announcement video and the cover's key-visual flag.
		const coverVideoIdRaw = formData.get('coverVideoId')?.toString() || null;
		const coverVideoPortrait = formData.get('coverVideoPortrait')?.toString() === 'true';
		const coverShowsTitle = formData.get('coverShowsTitle')?.toString() === 'true';

		let galleryIds: string[] = [];
		try { galleryIds = galleryMediaIdsRaw ? JSON.parse(galleryMediaIdsRaw) : []; } catch { /* ignore */ }


		if (env.USE_MOCK_DATA) {
			const eventIndex = MOCK_EVENTS.findIndex((e) => e.id === id);
			if (eventIndex === -1) return fail(404, { error: 'Cet événement n’existe plus. Rechargez la page.' });
			MOCK_EVENTS[eventIndex] = {
				...MOCK_EVENTS[eventIndex],
				coverMediaId: coverMediaId || null,
				updatedAt: new Date()
			} as typeof MOCK_EVENTS[number];
			return { success: 'Photos mises à jour' };
		}

		try {
			const { updateEvent } = await import('#lib/server/services/events.ts');
			const { saveEventVisuals } = await import('#lib/server/services/media.ts');

			// Link the Visuals to the Event, cover first; Event Photos are
			// never touched here (issue 045), nor made the Visual cover.
			const saved = await saveEventVisuals(id, coverMediaId, galleryIds);
			// The announcement video must be one of this Event's videos; a
			// Media of another Event or of another type is refused (null).
			let coverVideoId: string | null = null;
			if (coverVideoIdRaw) {
				const { db } = await import('#lib/server/db/index.ts');
				const { media: mediaTable } = await import('#lib/server/db/schema.ts');
				const { and, eq } = await import('drizzle-orm');
				const [video] = await db
					.select({ id: mediaTable.id })
					.from(mediaTable)
					.where(and(eq(mediaTable.id, coverVideoIdRaw), eq(mediaTable.eventId, id), eq(mediaTable.type, 'video')))
					.limit(1);
				coverVideoId = video?.id ?? null;
			}
			await updateEvent(id, {
				coverMediaId: coverMediaId && saved.includes(coverMediaId) ? coverMediaId : null,
				coverVideoId,
				// The shape is reset when the video is removed.
				coverVideoPortrait: coverVideoId ? coverVideoPortrait : false,
				coverShowsTitle,
			});
		} catch (error) {
			logger.error({ err: error }, 'Error updating media');
			return fail(500, { error: 'Échec de la mise à jour des photos' });
		}

		return { success: 'Photos mises à jour' };
	},

	// Save the « Portfolio » tab's Event Photos (issue 045): the ones it
	// holds and which is the project cover. Kept apart from the Visuals.
	updateEventPhotos: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;

		const formData = await request.formData();
		const coverId = formData.get('eventPhotoCoverId')?.toString() || null;
		let photoIds: string[] = [];
		try {
			const parsed = JSON.parse(formData.get('eventPhotoIds')?.toString() || '[]');
			if (Array.isArray(parsed)) photoIds = parsed.filter((value): value is string => typeof value === 'string');
		} catch { /* ignore */ }

		if (env.USE_MOCK_DATA) {
			return { success: 'Photos de l’événement enregistrées (mode démo — non persistées)' };
		}

		try {
			const { saveEventPhotos } = await import('#lib/server/services/media.ts');
			await saveEventPhotos(id, photoIds, coverId);
		} catch (error) {
			logger.error({ err: error }, 'Error saving Event Photos');
			return fail(500, { error: 'Échec de l’enregistrement des photos de l’événement.' });
		}

		return { success: 'Photos de l’événement enregistrées.' };
	},

	// Delete a single photo immediately
	deletePhoto: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;

		const formData = await request.formData();
		const mediaId = formData.get('mediaId')?.toString();
		if (!mediaId) return fail(400, { error: 'Choisissez un fichier.' });

		if (env.USE_MOCK_DATA) {
			return { success: 'Photo supprimée' };
		}

		try {
			const { db } = await import('#lib/server/db/index.ts');
			const { media } = await import('#lib/server/db/schema.ts');
			const { eq, and } = await import('drizzle-orm');
			const { deleteMedia } = await import('#lib/server/services/media.ts');

			// Security: verify media belongs to this event
			const [item] = await db.select().from(media)
				.where(and(eq(media.id, mediaId), eq(media.eventId, id)));
			if (!item) return fail(404, { error: 'Photo non trouvée' });

			await deleteMedia(mediaId);
			return { success: 'Photo supprimée' };
		} catch (error) {
			logger.error({ err: error, mediaId }, 'Error deleting photo');
			return fail(500, { error: 'Échec de la suppression de la photo' });
		}
	},

	// Save the « Dates & séances » tab: the picked Days and meals (issue
	// 019), then each Service's default Seating duration and its Seatings,
	// entered as start times (issue 020) — with the Event's Venue Capacity,
	// which inheriting Seatings follow (issue 021). A meal picked in the tab
	// but not saved yet is named by a placeholder, mapped to its Day and
	// meal by `serviceRefs`.
	saveSeatings: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;
		const formData = await request.formData();

		const pickedDays = parsePickedDays(
			typeof formData.get('days') === 'string' ? formData.get('days') as string : null
		);
		// A Draft may have no Days (ADR 0010), even after some were saved;
		// a published Event cannot drop every saved Day.
		let days: PickedServiceDay[];
		if (pickedDays.ok) {
			days = pickedDays.days;
		} else if (
			pickedDays.reason === 'empty' &&
			(env.USE_MOCK_DATA || (await isDraft(id)) || (await loadScheduleDays(id)).length === 0)
		) {
			days = [];
		} else {
			return fail(400, { error: pickedDaysErrorMessage(pickedDays.reason), fields: ['days'] });
		}
		const rawRefs = formData.get('serviceRefs');
		const refs = parseServiceRefs(typeof rawRefs === 'string' ? rawRefs : null, days);
		if (!refs) {
			return fail(400, {
				error: 'Les repas des séances ne correspondent pas aux jours sélectionnés.',
				fields: ['days'],
			});
		}
		const raw = formData.get('services');
		const parsed = parseSeatingsPayload(typeof raw === 'string' ? raw : null);
		if (!parsed.ok) {
			return fail(400, { error: seatingsPayloadErrorMessage(parsed.reason), fields: ['services'] });
		}
		const rawVenueCapacity = formData.get('venueCapacity');
		const venue = parseVenueCapacity(typeof rawVenueCapacity === 'string' ? rawVenueCapacity : null);
		if (!venue.ok) {
			return fail(400, { error: VENUE_CAPACITY_ERROR_MESSAGE, fields: ['venueCapacity'] });
		}

		// The Booking Window (issue 035): the opening is typed on the
		// Event's clock; both settings may be left empty.
		let timeZone = DEFAULT_EVENT_TIME_ZONE;
		if (env.USE_MOCK_DATA) {
			timeZone = MOCK_EVENTS.find((e: typeof MOCK_EVENTS[number]) => e.id === id)?.timeZone ?? timeZone;
		} else {
			const eventTimeZone = await getEventTimeZone(id).catch(() => null);
			if (!eventTimeZone) {
				return fail(404, { error: 'Événement introuvable.' });
			}
			timeZone = eventTimeZone;
		}
		const rawOpensAt = formData.get('bookingOpensAt');
		const rawClosesHoursBefore = formData.get('bookingClosesHoursBefore');
		const bookingWindow = parseBookingWindow(
			typeof rawOpensAt === 'string' ? rawOpensAt : null,
			typeof rawClosesHoursBefore === 'string' ? rawClosesHoursBefore : null,
			(day, minutes) => wallClockToInstant(day, minutes, timeZone)
		);
		if (!bookingWindow.ok) {
			return fail(400, {
				error: BOOKING_WINDOW_ERROR_MESSAGES[bookingWindow.reason],
				fields: [BOOKING_WINDOW_ERROR_FIELDS[bookingWindow.reason]],
			});
		}

		if (env.USE_MOCK_DATA) {
			return { success: 'Séances enregistrées (mode démo — non persistées)' };
		}

		try {
			// The Seatings' English follows their French (DeepL), compared
			// with what is saved before anything changes.
			const english = await englishSeatings(parsed.services, await loadSeatingsEditor(id), id);

			// The Days first: this refuses to remove a Day or Service that
			// still has Reservations, and recomputes the Event's start/end
			// dates from its first and last Day.
			await saveEventSchedule(id, days);

			// Then the Seatings, with the placeholders swapped for the
			// Services just created; saved Services keep their id.
			const realIds = new Map(
				(await loadSeatingsEditor(id)).map((service) => [serviceKey(service.date, service.kind), service.serviceId])
			);
			const placeholderIds = new Set(refs.map((ref) => ref.ref));
			const services = [
				...english.value.filter((service) => !placeholderIds.has(service.serviceId)),
				...resolveServiceRefs(english.value.filter((service) => placeholderIds.has(service.serviceId)), refs, realIds),
			];
			const result = await saveServiceSeatings(id, services, venue.venueCapacity, { actorId: locals.user!.id });
			await saveBookingWindow(id, bookingWindow.window);

			if (result.removedSeatingIds.length > 0) {
				const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
				for (const seatingId of result.removedSeatingIds) {
					await recordAuditLog({
						adminId: locals.user!.id,
						action: 'session.delete',
						entityType: 'session',
						entityId: seatingId,
					});
				}
			}

			// Overlaps were flagged in the editor before saving; they are a
			// warning, not a refusal (PRD), so the save goes through and
			// reports them again.
			const warning = result.overlaps.length > 0
				? ` ${formatSeatingOverlapWarning(result.overlaps)}`
				: '';
			const translation = english.translationFailed
				? ' La traduction anglaise a échoué : elle sera retentée au prochain enregistrement.'
				: '';
			// The new Seatings' ids, for the editor's drafts (issue 019); a
			// Draft's autosave shows no success toast, except for the
			// translation warning (overlaps are flagged in the editor).
			return {
				success: `Séances enregistrées.${warning}${translation}`,
				seatingIds: result.seatingIds,
				...(english.translationFailed ? { translationFailed: true as const } : {}),
			};
		} catch (err) {
			if (err instanceof ScheduleSaveRefusedError) {
				return fail(400, { error: err.message });
			}
			logger.error({ err }, 'Save seatings error');
			return fail(500, { error: 'Échec de l’enregistrement des séances.' });
		}
	},

	// « Fermer aux réservations » and « Rouvrir » act at once, apart from any save of the tab.
	closeBookings: async ({ request, params, locals }) => {
		requireAdmin(locals);
		return setBookingsClosedFromEditor(await request.formData(), params.id, locals.user!.id, true);
	},

	reopenBookings: async ({ request, params, locals }) => {
		requireAdmin(locals);
		return setBookingsClosedFromEditor(await request.formData(), params.id, locals.user!.id, false);
	},

	// Save the « Menus & tarifs » tab (issue 022): the Event's Menus and,
	// per Service, its Menu and price.
	savePricing: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id } = params;
		const formData = await request.formData();

		const {
			parsePricingPayload,
			pricingPayloadErrorMessage,
			savePricing,
			eventHasReservations,
			loadPricingEditor,
		} = await import(
			'#lib/server/services/service-pricing.ts'
		);
		const raw = formData.get('pricing');
		const parsed = parsePricingPayload(typeof raw === 'string' ? raw : null);
		if (!parsed.ok) {
			return fail(400, { error: pricingPayloadErrorMessage(parsed.reason), fields: ['pricing'] });
		}

		// A Portfolio-only Event's « Menus » tab (issue 082): only the
		// Menus and each Service's Menu are saved — its hidden prices,
		// currency, Deposit, refund and extras stay exactly as stored,
		// whatever the form posts.
		const { db } = await import('#lib/server/db/index.ts');
		const stored = await loadPricingEditor(id);
		const portfolioOnly = isPortfolioOnly(
			{ lastSeatingStart: await lastSeatingStart(id), hasReservations: await eventHasReservations(db, id) },
			new Date()
		);
		let payload = parsed.payload;
		if (portfolioOnly) {
			const storedPrices = new Map(stored.services.map((service) => [service.serviceId, service.priceAmount]));
			payload = {
				menus: payload.menus,
				drinkCards: payload.drinkCards,
				services: payload.services.map((service) => ({
					...service,
					priceAmount: storedPrices.get(service.serviceId) ?? null,
					clearLegacyPrices: false,
				})),
			};
		}

		// The tab's extras section (issue 067) saves with the same action;
		// absent (the new-event form), the extras are left as they are —
		// and skipped entirely for a Portfolio-only Event (issue 082).
		const { parseExtrasPayload, extrasPayloadErrorMessage, loadExtrasEditor, saveExtras } = await import(
			'#lib/server/services/event-extras.ts'
		);
		const extrasRaw = formData.get('extras');
		let extrasParsed: ReturnType<typeof parseExtrasPayload> | null = null;
		if (typeof extrasRaw === 'string' && !portfolioOnly) {
			extrasParsed = parseExtrasPayload(extrasRaw);
			if (!extrasParsed.ok) {
				return fail(400, { error: extrasPayloadErrorMessage(extrasParsed.reason), fields: ['extras'] });
			}
		}

		if (env.USE_MOCK_DATA) {
			return { success: 'Menus et tarifs enregistrés (mode démo — non persistés)' };
		}

		try {
			const english = await englishPricing(payload, stored, id);
			const { menuIds, drinkCardIds } = await savePricing(id, english.value, { actorId: locals.user!.id });
			const englishExtras = extrasParsed
				? await translateExtras(extrasParsed.payload.extras, await loadExtrasEditor(id), getTranslator())
				: null;
			if (englishExtras?.translationFailed) {
				logger.error({ err: englishExtras.error, eventId: id }, 'Extras English translation failed');
			}
			const translationFailed = english.translationFailed || (englishExtras?.translationFailed ?? false);
			const { extraIds } = englishExtras
				? await saveExtras(id, { extras: englishExtras.value }, { actorId: locals.user!.id })
				: { extraIds: undefined };
			// The new Menus' and extras' ids, for the editor's drafts (issue 019); a
			// Draft's autosave shows no success toast, except for this warning.
			return {
				success: translationFailed
					? 'Menus et tarifs enregistrés, mais la traduction anglaise a échoué : elle sera retentée au prochain enregistrement.'
					: 'Menus et tarifs enregistrés.',
				menuIds,
				drinkCardIds,
				extraIds,
				...(translationFailed ? { translationFailed: true as const } : {}),
			};
		} catch (err) {
			if (err instanceof ScheduleSaveRefusedError) {
				return fail(400, { error: err.message });
			}
			logger.error({ err }, 'Save pricing error');
			return fail(500, { error: 'Échec de l’enregistrement des menus et tarifs.' });
		}
	},

	// Create promotion code action
	createPromoCode: async ({ request, params, locals }) => {
		requireAdmin(locals);
		const { id: eventId } = params;

		if (env.USE_MOCK_DATA) {
			return { success: 'Code promo créé (mode démo — non persisté)' };
		}

		const formData = await request.formData();
		const name = formData.get('name')?.toString().trim();
		const code = formData.get('code')?.toString().trim();
		const discountType = formData.get('discountType')?.toString();
		const discountValueRaw = formData.get('discountValue')?.toString();
		const maxRedemptionsRaw = formData.get('maxRedemptions')?.toString().trim();
		const expiresAtRaw = formData.get('expiresAt')?.toString().trim();

		if (!name) return fail(400, { error: 'Donnez un nom à ce code.', field: 'name' });
		if (!code) return fail(400, { error: 'Écrivez le code.', field: 'code' });
		if (!/^[A-Z0-9_-]+$/i.test(code)) return fail(400, { error: 'Lettres sans accent, chiffres et tirets, sans espace.', field: 'code' });
		if (discountType !== 'percent' && discountType !== 'amount') return fail(400, { error: 'Choisissez un type de réduction.' });

		// Cents for an amount, whole points for a percentage; a refusal goes under the field.
		const refuseValue = (error: string) => fail(400, { error, field: 'discountValue' });
		let discountValue: number;
		if (discountType === 'amount') {
			const parsed = parseAmountInput(discountValueRaw ?? null);
			if ('error' in parsed) return refuseValue(AMOUNT_REFUSAL);
			if (parsed.cents === 0) return refuseValue('Le montant doit être supérieur à zéro.');
			discountValue = parsed.cents;
		} else {
			const read = readPercent(discountValueRaw ?? '');
			if ('error' in read) return refuseValue(read.error);
			discountValue = read.percent;
		}

		const maxRedemptions = maxRedemptionsRaw ? parseInt(maxRedemptionsRaw) : undefined;
		if (maxRedemptionsRaw && (isNaN(maxRedemptions!) || maxRedemptions! <= 0)) {
			return fail(400, { error: 'Écrivez un nombre entier à partir de 1, ou laissez vide.', field: 'maxRedemptions' });
		}

		// Typed on the Event's clock (ADR 0006), whatever the clock of the server.
		let expiresAt: Date | undefined;
		if (expiresAtRaw) {
			const timeZone = await getEventTimeZone(eventId).catch(() => null);
			if (!timeZone) return fail(404, { error: 'Événement introuvable.' });
			const read = readWallClock(expiresAtRaw, (day, minutes) => wallClockToInstant(day, minutes, timeZone));
			if (!read) return fail(400, { error: 'Date d’expiration invalide.', field: 'expiresAt' });
			expiresAt = read;
		}

		try {
			const { createPromoCode } = await import('#lib/server/services/promo-codes.ts');
			const { coupon } = await createPromoCode({
				eventId,
				name,
				code: code.toUpperCase(),
				discountType: discountType as 'percent' | 'amount',
				discountValue,
				maxRedemptions,
				expiresAt,
			}, { actorId: locals.user!.id });
			const off = coupon.discountType === 'amount'
				? formatCurrency(coupon.discountValue, coupon.currency ?? 'EUR', 'fr-FR')
				: `${coupon.discountValue}\u00a0%`;
			return { success: `Code ${code.toUpperCase()} créé : −${off}.` };
		} catch (err) {
			const { PromoCodeRefused } = await import('#lib/server/services/promo-codes.ts');
			if (err instanceof PromoCodeRefused) return fail(400, { error: err.message, field: err.field });
			logger.error({ err }, 'Create promo code error');
			return fail(500, { error: 'Le code n’a pas pu être créé. Réessayez.' });
		}
	},

	// Deactivate promotion code action
	deactivatePromoCode: async ({ request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			return { success: 'Code promo désactivé (mode démo — non persisté)' };
		}

		const formData = await request.formData();
		const promoCodeId = formData.get('promoCodeId')?.toString();
		if (!promoCodeId) return fail(400, { error: 'Code promo introuvable. Rechargez la page.' });

		try {
			const { deactivatePromoCode } = await import('#lib/server/services/promo-codes.ts');
			await deactivatePromoCode(promoCodeId, { actorId: locals.user!.id });
			return { success: 'Code promo désactivé' };
		} catch (err) {
			const { PromoCodeRefused } = await import('#lib/server/services/promo-codes.ts');
			if (err instanceof PromoCodeRefused) return fail(400, { error: err.message });
			logger.error({ err }, 'Deactivate promo code error');
			return fail(500, { error: 'Le code n’a pas pu être désactivé. Réessayez.' });
		}
	},

	// « Réactiver », and « Annuler » after « Désactiver »
	reactivatePromoCode: async ({ request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			return { success: 'Code promo réactivé (mode démo — non persisté)' };
		}

		const formData = await request.formData();
		const promoCodeId = formData.get('promoCodeId')?.toString();
		if (!promoCodeId) return fail(400, { error: 'Code promo introuvable. Rechargez la page.' });

		try {
			const { reactivatePromoCode } = await import('#lib/server/services/promo-codes.ts');
			const code = await reactivatePromoCode(promoCodeId, { actorId: locals.user!.id });
			return { success: `Code ${code} réactivé` };
		} catch (err) {
			const { PromoCodeRefused } = await import('#lib/server/services/promo-codes.ts');
			if (err instanceof PromoCodeRefused) return fail(400, { error: err.message, another: err.another });
			logger.error({ err }, 'Reactivate promo code error');
			return fail(500, { error: 'Le code n’a pas pu être réactivé. Réessayez.' });
		}
	}
};

// The saves that change what the Event holds mark it modified, whatever
// they write: the Events list sorts by « Dernière modification ».
const CONTENT_ACTIONS = new Set([
	'saveBrief',
	'updateEvent',
	'updatePublication',
	'updateMedia',
	'updateEventPhotos',
	'deletePhoto',
	'saveSeatings',
	'savePricing',
]);

/** The last change of the Event that the page knew when it sent `request`, if it said so. */
async function knownChange(request: Request): Promise<Date | null> {
	const value = (await request.clone().formData()).get(KNOWN_CHANGE_FIELD);
	const known = typeof value === 'string' ? new Date(value) : null;
	return known && !Number.isNaN(known.getTime()) ? known : null;
}

/**
 * A save that says which change of the Event its page knows goes only if it is still the
 * last one, unless the Event is a Draft (ADR 0010). The answer says from which change to
 * which this save has brought the Event: its page then knows its own.
 */
function touching(action: Actions[string]): Actions[string] {
	return async (event) => {
		if (env.USE_MOCK_DATA) return action(event);
		requireAdmin(event.locals);
		const { id } = event.params;
		const service = await import('#lib/server/services/events.ts');
		const changed = (from: Date, to: Date) => ({ changed: { from: from.toISOString(), to: to.toISOString() } });

		const known = await knownChange(event.request);
		const claim = known && (await service.claimEventSave(id, known));
		if (claim && 'changedAt' in claim) return fail(409, { outdated: claim.changedAt.toISOString() });
		const from = claim ? known : await service.eventChangedAt(id);
		const release = async () => (claim && known ? service.releaseEventSave(id, known, claim.mark) : null);

		let result: Awaited<ReturnType<typeof action>>;
		try {
			result = await action(event);
		} catch (err) {
			await release();
			throw err;
		}
		if (isActionFailure(result)) {
			const now = await release();
			// Refused half-way: what was written before is this page's own change.
			return from && now && now.getTime() !== from.getTime() ? fail(result.status, Object.assign({}, result.data, changed(from, now))) : result;
		}
		try {
			const now = await service.touchEvent(id);
			return from && now ? Object.assign({}, result, changed(from, now)) : result;
		} catch (err) {
			logger.warn({ err }, 'Could not mark the Event modified');
			return result;
		}
	};
}

export const actions: Actions = Object.fromEntries(
	Object.entries(editorActions).map(([name, action]) => [name, CONTENT_ACTIONS.has(name) ? touching(action) : action])
);

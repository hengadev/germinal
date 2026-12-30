import { db } from '../db';
import { logger } from '#lib/server/logger.ts';
import { incrementWaitlistSignup } from '../metrics';
import { waitlist, eventDays, eventServices, eventSessions, events } from '../db/schema';
import { eq, and, asc, count, gt, sql, inArray } from 'drizzle-orm';
import { queueEmail, sendEmailNow } from '../jobs/process-email-queue';
import { mayHaveLeft } from '../may-have-left';
import { loadSeatingAccess, toAccessEvent, toAccessSeating } from './event-access';
import { waitlistEmail, type WaitlistSeating } from './waitlist-message';
import { markTold, waitsAgain } from './waitlist-told';
import { ANONYMOUS, waitlistAccess, type WaitlistRefusal } from '#lib/utils/event-access.ts';
import { bookingClosesAt, DEFAULT_BOOKING_WINDOW } from '#lib/utils/booking-window.ts';
import { nameColumns } from '#lib/utils/person-name.ts';
import { resolveSeatingPrice } from '#lib/utils/seating-price.ts';
import { whoFits } from '#lib/utils/waitlist-words.ts';

/** A waitlist entry's name columns: first and last name, and the full name
 * the previous app version still reads (waitlist.name). */
function waitlistNameColumns(input: { firstName?: string; lastName?: string; name?: string }) {
	const n = nameColumns(input);
	return { firstName: n.firstName, lastName: n.lastName, name: n.fullName };
}

/** Thrown when Event access refuses a Seating's Waitlist; `reason` says why. */
export class WaitlistNotAvailableError extends Error {
	constructor(public readonly reason: WaitlistRefusal) {
		super('Waitlist is not available for this session');
		this.name = 'WaitlistNotAvailableError';
	}
}

/**
 * Whether the Seating's Waitlist can be joined or notified now, as Event
 * access (issue 030) decides: never for a Seating of an unpublished Event,
 * an unpublished, unpriced or started Seating, one without a Waitlist, or
 * one outside its Booking Window (035). When allowed, also gives the
 * instant the Seating's Booking Window closes.
 */
async function waitlistDecision(sessionId: string) {
	const found = await loadSeatingAccess(db, sessionId);
	if (!found) return { allowed: false as const, reason: 'seating-unpublished' as const };
	const decision = waitlistAccess({ event: found.event, seating: found.access, viewer: ANONYMOUS, now: new Date() });
	if (!decision.allowed) return decision;
	return {
		allowed: true as const,
		closesAt: bookingClosesAt(found.event.bookingWindow ?? DEFAULT_BOOKING_WINDOW, found.access.startTime),
	};
}

/**
 * Join a waitlist for a sold-out session
 */
export async function joinWaitlist(input: {
	sessionId: string;
	email: string;
	firstName?: string;
	lastName?: string;
	/** @deprecated One name, split at its first space. */
	name?: string;
	phone?: string;
	quantity: number;
	notificationPreference?: 'email' | 'sms' | 'both';
}) {
	const decision = await waitlistDecision(input.sessionId);
	if (!decision.allowed) {
		throw new WaitlistNotAvailableError(decision.reason);
	}

	// Check if already on waitlist (not yet notified)
	const existing = await db.query.waitlist.findFirst({
		where: and(
			eq(waitlist.eventSessionId, input.sessionId),
			eq(waitlist.email, input.email),
			// A request that has ended does not stand in the way of a new one.
			waits()
		),
	});

	if (existing) {
		throw new Error('You are already on the waitlist for this session');
	}

	// Add to waitlist: it expires in 7 days, or when the Seating's Booking
	// Window closes (035) if that comes first.
	const expiresAt = new Date(Math.min(Date.now() + 7 * 24 * 60 * 60 * 1000, decision.closesAt.getTime()));

	const [entry] = await db.insert(waitlist).values({
		eventSessionId: input.sessionId,
		email: input.email,
		...waitlistNameColumns(input),
		phone: input.phone ?? null,
		notificationPreference: input.notificationPreference ?? 'both',
		quantity: input.quantity,
		expiresAt,
	}).returning();

	incrementWaitlistSignup();
	return entry;
}

/**
 * Expire the Waitlist entries, not yet notified, of every Seating whose
 * Booking Window has closed (issue 035): once a Seating's bookings close,
 * its Waitlist stops. Run by the `expire-closed-waitlists` job; also
 * catches Seatings whose window an Admin moved after Guests joined.
 */
export async function expireClosedWaitlistEntries(now: Date = new Date()): Promise<{ expired: number }> {
	const closedSeatings = db
		.select({ id: eventSessions.id })
		.from(eventSessions)
		.innerJoin(events, eq(eventSessions.eventId, events.id))
		.where(
			sql`${eventSessions.startTime} - make_interval(hours => coalesce(${events.bookingClosesHoursBefore}, 0)) <= ${now.toISOString()}::timestamptz`
		);
	const expired = await db
		.update(waitlist)
		.set({ expiresAt: now })
		.where(and(
			eq(waitlist.notified, false),
			gt(waitlist.expiresAt, now),
			inArray(waitlist.eventSessionId, closedSeatings)
		))
		.returning({ id: waitlist.id });
	return { expired: expired.length };
}

type Entry = typeof waitlist.$inferSelect;

/** Whoever is in the line of a Seating: not told, and their request still runs. */
const waits = (now = new Date()) => and(eq(waitlist.notified, false), gt(waitlist.expiresAt, now));

/** The order of the line. Two requests of the same instant keep one order. */
const FIRST_COME = [asc(waitlist.createdAt), asc(waitlist.id)];

/** A Seating as the Waitlist needs it. */
export type SeatingWaitedFor = WaitlistSeating & {
	id: string;
	titleEn: string | null;
	titleFr: string | null;
	totalCapacity: number | null;
	/** The places that a booking can still take: one held by a payment under way is not. Null without a limit. */
	free: number | null;
	/** Why nobody can be told of it now, as Event access decides (issue 030). */
	refusal: WaitlistRefusal | null;
};

/** The Seatings of these ids, with what decides on telling whoever waits for them. */
export async function seatingsWaitedFor(ids: string[]): Promise<SeatingWaitedFor[]> {
	if (ids.length === 0) return [];
	const rows = await db
		.select({ seating: eventSessions, event: events, kind: eventServices.kind, servicePriceAmount: eventServices.priceAmount })
		.from(eventSessions)
		.innerJoin(eventServices, eq(eventSessions.serviceId, eventServices.id))
		.innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
		.innerJoin(events, eq(eventDays.eventId, events.id))
		.where(inArray(eventSessions.id, ids));

	const now = new Date();
	return rows.map(({ seating, event, kind, servicePriceAmount }: typeof rows[number]): SeatingWaitedFor => {
		const price = resolveSeatingPrice({
			servicePriceAmount,
			eventCurrency: event.currency,
			legacyPriceAmount: seating.legacyPriceAmount,
			legacyCurrency: seating.legacyCurrency,
		});
		const access = toAccessSeating(seating, price);
		const decision = waitlistAccess({ event: toAccessEvent(event), seating: access, viewer: ANONYMOUS, now });
		return {
			id: seating.id,
			titleEn: seating.titleEn,
			titleFr: seating.titleFr,
			event: { id: event.id, timeZone: event.timeZone, titleEn: event.titleEn, titleFr: event.titleFr },
			kind,
			startTime: seating.startTime,
			price,
			totalCapacity: seating.totalCapacity,
			free: seating.availableCapacity === null ? null : Math.max(0, seating.availableCapacity),
			refusal: decision.allowed ? null : decision.reason,
		};
	});
}

/** How many requests wait for each of these Seatings; none for a Seating that nobody waits for. */
export async function countWaiting(seatingIds: string[]): Promise<Map<string, number>> {
	if (seatingIds.length === 0) return new Map();
	const rows: { seatingId: string; waiting: number }[] = await db
		.select({ seatingId: waitlist.eventSessionId, waiting: count() })
		.from(waitlist)
		.where(and(inArray(waitlist.eventSessionId, seatingIds), waits()))
		.groupBy(waitlist.eventSessionId);
	return new Map(rows.map((row) => [row.seatingId, row.waiting]));
}

/**
 * What became of the message to one person. `queued`: an email of the queue, which says later
 * what became of it (`settleWaitlistEmail`). `unknown`: no answer came, it may have left.
 */
type Outcome = 'left' | 'queued' | 'unknown' | 'refused';

/**
 * Write to someone who is already marked « on its way », then note what became of it. By text for
 * who asked for it; by email when no text can reach them, since they all gave an address.
 */
async function tell(entry: Entry, seating: SeatingWaitedFor, atOnce: boolean): Promise<Outcome> {
	const outcomes: Outcome[] = [];
	const byEmail = async (): Promise<Outcome> => {
		try {
			const email = waitlistEmail(entry, seating);
			// Refused in the end, this email must not put back in the line someone a text may have reached.
			if (outcomes.includes('unknown')) email.metadata = { ...email.metadata, textMayHaveLeft: true };
			await (atOnce ? sendEmailNow(email) : queueEmail(email));
			return atOnce ? 'left' : 'queued';
		} catch (err) {
			logger.error({ err, waitlistEntryId: entry.id }, '[Waitlist] Failed to send an email');
			return atOnce && mayHaveLeft(err) ? 'unknown' : 'refused';
		}
	};
	const byText = async (phone: string): Promise<Outcome> => {
		try {
			const { sendWaitlistNotificationSMS } = await import('./sms');
			const left = await sendWaitlistNotificationSMS({
				phone,
				name: entry.name,
				event: seating.event,
				kind: seating.kind,
				sessionStartTime: seating.startTime,
				timeZone: seating.event.timeZone,
				free: seating.free,
			});
			return left ? 'left' : 'refused';
		} catch (err) {
			logger.error({ err, waitlistEntryId: entry.id }, '[Waitlist] Failed to send a text');
			return mayHaveLeft(err) ? 'unknown' : 'refused';
		}
	};

	if (entry.phone && entry.notificationPreference !== 'email') outcomes.push(await byText(entry.phone));
	if (entry.notificationPreference !== 'sms' || !outcomes.length || outcomes[0] === 'refused') outcomes.push(await byEmail());
	const outcome = (['left', 'queued', 'unknown'] as const).find((one) => outcomes.includes(one)) ?? 'refused';

	try {
		if (outcome === 'left') await markTold(entry.id);
		if (outcome === 'refused') await waitsAgain(entry.id);
	} catch (err) {
		// They stay « on its way »: better one person not told than one told twice.
		logger.error({ err, waitlistEntryId: entry.id }, '[Waitlist] Failed to note what became of a message');
	}
	return outcome;
}

/**
 * Choose among whoever waits for a Seating, and mark them « on its way » before anything leaves:
 * two Admins, or two bookings cancelled at once, wait for each other here and never take the
 * same person.
 */
async function take(seatingId: string, choose: (waiting: Entry[]) => Entry[]): Promise<Entry[]> {
	return db.transaction(async (tx: typeof db) => {
		const waiting = await tx
			.select()
			.from(waitlist)
			.where(and(eq(waitlist.eventSessionId, seatingId), waits()))
			.orderBy(...FIRST_COME)
			.for('update');
		const chosen = choose(waiting);
		if (chosen.length > 0) {
			await tx.update(waitlist).set({ notified: true, notifiedAt: null }).where(inArray(waitlist.id, chosen.map((entry) => entry.id)));
		}
		return chosen;
	});
}

/**
 * Tell the first in line that places are free again. Called after a Reservation is cancelled or
 * expires, with the places it gave back: of these, only those that are really free are offered.
 */
export async function notifyWaitlist(sessionId: string, availableCapacity: number) {
	const [seating] = await seatingsWaitedFor([sessionId]);
	// Nobody is invited to book a Seating Event access would refuse.
	if (!seating || seating.refusal) return { notified: 0 };

	const offered = Math.min(availableCapacity, seating.free ?? Infinity);
	const entries = await take(sessionId, (waiting) => whoFits(waiting, offered));
	const outcomes = await Promise.all(entries.map((entry) => tell(entry, seating, false)));
	return { notified: outcomes.filter((outcome) => outcome === 'left' || outcome === 'queued').length };
}

/** What an Admin's click did, by name: the page says it. */
export type Telling =
	| { refusal: WaitlistRefusal | 'gone' | 'no-room' }
	| { refusal?: undefined; told: string[]; unknown: string[]; refused: string[] };

async function tellAtOnce(entries: Entry[], seating: SeatingWaitedFor): Promise<Telling> {
	const outcomes = await Promise.all(entries.map((entry) => tell(entry, seating, true)));
	const those = (outcome: Outcome) => entries.filter((_, i) => outcomes[i] === outcome).map((entry) => entry.name);
	return { told: those('left'), unknown: those('unknown'), refused: those('refused') };
}

/**
 * « Prévenir les prochains »: `named` are those the question named. Whoever was told meanwhile, or
 * no longer fits, is left out, and nobody comes in their place without having been named.
 */
export async function tellNext(seatingId: string, named: string[]): Promise<Telling> {
	const [seating] = await seatingsWaitedFor([seatingId]);
	if (!seating) return { refusal: 'gone' };
	if (seating.refusal) return { refusal: seating.refusal };
	if (seating.free === 0) return { refusal: 'no-room' };

	const entries = await take(seatingId, (waiting) => whoFits(waiting, seating.free).filter(({ id }) => named.includes(id)));
	return entries.length > 0 ? tellAtOnce(entries, seating) : { refusal: 'gone' };
}

/** Write to one person of the list. `evenFull`: an Admin was told that there is no room for them, and said yes. */
export async function tellOne(entryId: string, { evenFull = false } = {}): Promise<Telling> {
	const entry = await db.query.waitlist.findFirst({ where: eq(waitlist.id, entryId) });
	const [seating] = entry ? await seatingsWaitedFor([entry.eventSessionId]) : [];
	if (!entry || !seating) return { refusal: 'gone' };
	if (seating.refusal) return { refusal: seating.refusal };
	if (!evenFull && whoFits([entry], seating.free).length === 0) return { refusal: 'no-room' };

	const entries = await take(entry.eventSessionId, (waiting) => waiting.filter(({ id }) => id === entryId));
	return entries.length > 0 ? tellAtOnce(entries, seating) : { refusal: 'gone' };
}

/**
 * « Emails non partis » in À traiter, and their part of the red number: the emails that the app has
 * given up sending. Read from the queue each time, by one function for both. The red number is on
 * every page of the admin: the bodies are never read here, and nothing more is asked of the
 * database when no email has failed.
 *
 * What an Admin does about one is in `failed-email-sending.ts`.
 */
import { and, desc, eq, gt, inArray, lt, or } from 'drizzle-orm';
import { db } from '../db';
import { emailQueue, events, eventSessions, giftCards, reservations, waitlist } from '../db/schema';
import { emailMetadata } from '../email-metadata';
import { ANONYMISED_EMAIL } from '../jobs/purge-personal-data';
import { brevoStatus, noteMayHaveLeft } from '../may-have-left';
import { emailKindFr, isEmailKind, type EmailKind } from '#lib/utils/email-kinds.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { dayOf } from '#lib/utils/event-time.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';
import { shortDate } from '#lib/utils/french-dates.ts';
import { giftCardResendRefusal, normaliseGiftCardCode } from '#lib/utils/gift-card.ts';
import { normaliseEmail } from '#lib/utils/guest-email.ts';

/** Being sent by an Admin, now. Older than this, the sending was cut, and nobody knows. */
export const SENDING_LASTS_MS = 2 * 60_000;

export interface FailedEmail {
	id: string;
	/** Changes each time that someone sends it: an Admin acts on what their page showed. */
	version: number;
	kind: string;
	/** Its name in French. */
	name: string;
	/** Where it goes when it is sent again; null when there is nobody to write to. */
	to: string | null;
	/** « Table d’hiver · 22 janv. 2027 · Alice Fontaine ». */
	about: string;
	failedAt: Date;
	why: string;
	/** Nobody answered: it may have arrived. */
	mayHaveLeft: boolean;
	/** Why it is not sent again to this address from here; null when it can be. */
	blocked: string | null;
	/**
	 * What else a corrected address is written in: the Reservation, when the Admin asks for it, the
	 * Waitlist always, nothing. Null when the address is not corrected from here.
	 */
	correction: 'reservation' | 'waitlist' | 'nothing' | null;
	/** Whoever receives it can open the Ticket. */
	opensTicket: boolean;
	reservationId: string | null;
	waitlistEntryId: string | null;
	/** Where the rest is done. */
	open: { href: string; label: string } | null;
}

/** They open the Ticket, and say when the meal is. */
const TICKET: EmailKind[] = ['ticket_confirmation', 'reservation_modified', 'event_reminder'];
const TO_GUEST: EmailKind[] = [...TICKET, 'reservation_cancelled', 'reservation_refunded', 'thank_you'];
/** Their link lets choose the password of an account, for a while only. */
const PASSWORD: EmailKind[] = ['staff_invite', 'admin_invite', 'staff_password_reset', 'admin_password_reset'];
const TEAM: EmailKind[] = [...PASSWORD, 'account_address_changed', 'staff_assignment', 'task_assignment'];

/** Says that this kind of email holds a link to a password: it is never sent a second time. */
export const holdsPasswordLink = (type: string) => (PASSWORD as string[]).includes(type);

/** An email writes the code as it is read, in groups. */
const cardCode = (meta: Record<string, unknown>) => (text(meta.code) ? normaliseGiftCardCode(meta.code as string) : null);
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/**
 * What a later email makes useless: it says the same, or better. Null for those that stand alone:
 * a second refund does not tell of the first.
 */
function subjectOf(email: { type: string; recipient: string; metadata: unknown }): string | null {
	const { type } = email;
	const meta = emailMetadata(email.metadata);
	const { reservationId, waitlistEntryId } = meta;
	const recipient = normaliseEmail(email.recipient);
	if ((TICKET as string[]).includes(type)) return text(reservationId) && `ticket ${reservationId}`;
	if (type === 'reservation_cancelled' || type === 'thank_you') return text(reservationId) && `${type} ${reservationId}`;
	if (holdsPasswordLink(type)) return `password ${recipient}`;
	if (type === 'contact_notification') return text(waitlistEntryId) && `waitlist ${waitlistEntryId}`;
	if (type === 'gift_card') return cardCode(meta) && `card ${cardCode(meta)}`;
	if (type === 'newsletter_confirmation') return `newsletter ${recipient}`;
	return null;
}

/** Why, for someone who has never heard of Brevo. */
export function whyFr(lastError: string | null): string {
	const status = brevoStatus(lastError);
	if (noteMayHaveLeft(lastError)) return 'Le service d’envoi n’a pas répondu : l’email est peut-être arrivé.';
	if (status === null) return 'Le service d’envoi n’était pas joignable.';
	if (status === 401 || status === 403) return 'Le service d’envoi refuse l’accès à l’application. Prévenez la personne qui s’en occupe.';
	if (status === 402) return 'Il n’y a plus de crédit chez le service d’envoi. Prévenez la personne qui s’en occupe.';
	if (status === 429) return 'Trop d’emails partaient en même temps.';
	if (status >= 500) return 'Le service d’envoi était en panne.';
	return /\bemail\b[^.]*\bnot valid\b|\binvalid\b[^.]*\bemail\b/i.test(lastError ?? '')
		? 'L’adresse n’est pas valide.'
		: 'Le service d’envoi a refusé cet email.';
}

const KEPT = {
	id: emailQueue.id,
	type: emailQueue.type,
	recipient: emailQueue.recipient,
	metadata: emailQueue.metadata,
	status: emailQueue.status,
	attempts: emailQueue.attempts,
	lastError: emailQueue.lastError,
	lastAttemptAt: emailQueue.lastAttemptAt,
	createdAt: emailQueue.createdAt,
};
type Kept = Pick<typeof emailQueue.$inferSelect, keyof typeof KEPT>;

/** Without the emails that a later one has made useless. */
async function stillNeeded(failed: Kept[]): Promise<Kept[]> {
	const compared = failed.filter((email) => subjectOf(email));
	if (compared.length === 0) return failed;
	const oldest = new Date(Math.min(...compared.map((email) => email.createdAt.getTime())));
	const types = new Set(compared.map((email) => email.type));
	if (TICKET.some((type) => types.has(type))) TICKET.forEach((type) => types.add(type));
	if (PASSWORD.some((type) => types.has(type))) PASSWORD.forEach((type) => types.add(type));
	const later: Kept[] = await db
		.select(KEPT)
		.from(emailQueue)
		.where(and(gt(emailQueue.createdAt, oldest), inArray(emailQueue.type, [...types])));

	const bySubject = new Map<string, Kept[]>();
	for (const email of later) {
		const subject = subjectOf(email);
		if (subject) bySubject.set(subject, [...(bySubject.get(subject) ?? []), email]);
	}
	return failed.filter(
		(email) =>
			!(bySubject.get(subjectOf(email) ?? '') ?? []).some(
				(other) => other.createdAt > email.createdAt && (other.status !== 'failed' || other.type === email.type)
			)
	);
}

const unique = (values: (string | null)[]) => [...new Set(values.filter((value) => value !== null))];
const about = (...parts: (string | null | false | undefined)[]) => parts.filter(Boolean).join(' · ');

/**
 * Every email that waits for an Admin, the latest first. `only`: that one, if it still does. One
 * that can no longer be of use to anybody leaves by itself, for a meal that is over or a client
 * who has been erased: the red number counts what there is to do. « Emails envoyés » still has it.
 */
export async function failedEmails({ only, now = new Date() }: { only?: string; now?: Date } = {}): Promise<FailedEmail[]> {
	const failed: Kept[] = await db
		.select(KEPT)
		.from(emailQueue)
		.where(
			and(
				or(
					eq(emailQueue.status, 'failed'),
					and(eq(emailQueue.status, 'sending'), lt(emailQueue.lastAttemptAt, new Date(now.getTime() - SENDING_LASTS_MS)))
				),
				only ? eq(emailQueue.id, only) : undefined
			)
		)
		.orderBy(desc(emailQueue.createdAt));
	if (failed.length === 0) return [];
	const emails = (await stillNeeded(failed)).map((email) => ({ ...email, meta: emailMetadata(email.metadata) }));

	const reservationIds = unique(emails.map(({ meta }) => text(meta.reservationId)));
	const entryIds = unique(emails.map(({ meta }) => text(meta.waitlistEntryId)));
	const codes = unique(emails.map(({ type, meta }) => (type === 'gift_card' ? cardCode(meta) : null)));
	const buyers = unique(emails.map(({ type, recipient }) => (type === 'gift_card_receipt' ? recipient : null)));

	const event = { titleFr: events.titleFr, titleEn: events.titleEn, timeZone: events.timeZone };
	const bookings = !reservationIds.length
		? []
		: await db
				.select({
					id: reservations.id,
					status: reservations.status,
					guestName: reservations.guestName,
					guestEmail: reservations.guestEmail,
					lastMovedAt: reservations.lastMovedAt,
					startTime: eventSessions.startTime,
					endTime: eventSessions.endTime,
					...event,
				})
				.from(reservations)
				.innerJoin(eventSessions, eq(reservations.eventSessionId, eventSessions.id))
				.innerJoin(events, eq(eventSessions.eventId, events.id))
				.where(inArray(reservations.id, reservationIds));
	const entries = !entryIds.length
		? []
		: await db
				.select({
					id: waitlist.id,
					name: waitlist.name,
					email: waitlist.email,
					seatingId: waitlist.eventSessionId,
					notified: waitlist.notified,
					notifiedAt: waitlist.notifiedAt,
					expiresAt: waitlist.expiresAt,
					startTime: eventSessions.startTime,
					...event,
				})
				.from(waitlist)
				.innerJoin(eventSessions, eq(waitlist.eventSessionId, eventSessions.id))
				.innerJoin(events, eq(eventSessions.eventId, events.id))
				.where(inArray(waitlist.id, entryIds));
	const cards = !codes.length && !buyers.length
		? []
		: await db
				.select({
					id: giftCards.id,
					code: giftCards.code,
					status: giftCards.status,
					expiresAt: giftCards.expiresAt,
					recipientEmail: giftCards.recipientEmail,
					buyerEmail: giftCards.buyerEmail,
					initialAmount: giftCards.initialAmount,
				})
				.from(giftCards)
				.where(
					or(
						codes.length ? inArray(giftCards.code, codes) : undefined,
						buyers.length ? inArray(giftCards.buyerEmail, buyers) : undefined
					)
				);

	type Booking = (typeof bookings)[number];
	type Entry = (typeof entries)[number];
	type Card = (typeof cards)[number];
	const bookingOf = new Map<string, Booking>(bookings.map((booking: Booking) => [booking.id, booking]));
	const entryOf = new Map<string, Entry>(entries.map((entry: Entry) => [entry.id, entry]));
	const evening = (of: Booking | Entry) => `${adminEventTitle(of)} · ${shortDate(of.startTime, of.timeZone)}`;

	const rows: FailedEmail[] = [];
	const useless = new Set<FailedEmail>();
	for (const { id, type, recipient, attempts, meta, lastError, status, ...email } of emails) {
		// A sending that was cut has kept the error of the time before.
		const cut = status === 'sending';
		const reservationId = text(meta.reservationId);
		const row: FailedEmail = {
			id,
			version: attempts,
			kind: type,
			name: emailKindFr(type),
			to: recipient,
			about: '',
			failedAt: email.lastAttemptAt ?? email.createdAt,
			why: cut ? 'L’envoi a été interrompu : l’email est peut-être arrivé.' : whyFr(lastError),
			mayHaveLeft: cut || noteMayHaveLeft(lastError),
			blocked: null,
			correction: null,
			opensTicket: (TICKET as string[]).includes(type),
			reservationId: null,
			waitlistEntryId: null,
			open: null,
		};
		rows.push(row);

		if ((TO_GUEST as string[]).includes(type)) {
			const booking = bookingOf.get(reservationId ?? '');
			if (!booking) {
				row.about = about(text(meta.guestName));
				row.correction = 'nothing';
				// Its link opens nothing any more.
				if (row.opensTicket) useless.add(row);
				continue;
			}
			row.reservationId = booking.id;
			row.open = { href: `/admin/reservations/${booking.id}`, label: 'Ouvrir la réservation' };
			if (booking.guestEmail === ANONYMISED_EMAIL || (row.opensTicket && (booking.status !== 'confirmed' || booking.endTime <= now))) {
				useless.add(row);
				continue;
			}
			row.about = about(evening(booking), booking.guestName);
			// Corrected on the Reservation since then: the old address may be that of somebody else.
			if (!meta.addressChosen) row.to = normaliseEmail(booking.guestEmail) === normaliseEmail(recipient) ? recipient : booking.guestEmail;
			row.blocked = row.opensTicket ? ticketRefusal(type, email.createdAt, booking, now) : null;
			if (row.blocked) continue;
			row.correction = 'reservation';
			if (!row.to) row.blocked = 'La réservation n’a plus d’adresse email.';
		} else if (type === 'contact_notification' && text(meta.waitlistEntryId)) {
			const entry = entryOf.get(text(meta.waitlistEntryId)!);
			// Told since then.
			if (entry?.notifiedAt) {
				rows.pop();
				continue;
			}
			if (!entry || entry.startTime <= now) {
				useless.add(row);
				continue;
			}
			row.open = { href: `/admin/waitlist?session=${entry.seatingId}`, label: 'Ouvrir la liste d’attente' };
			Object.assign(row, { waitlistEntryId: entry.id, about: about(evening(entry), entry.name), to: entry.email });
			if (entry.notified) {
				row.mayHaveLeft = true;
				row.blocked = 'Le message est peut-être arrivé : il n’est pas envoyé une deuxième fois. Appelez cette personne.';
			} else if (entry.expiresAt <= now) row.blocked = 'La demande de cette personne a expiré.';
			else row.correction = 'waitlist';
		} else if (type === 'gift_card' || type === 'gift_card_receipt') {
			const its: Card[] = cards.filter((card: Card) =>
				type === 'gift_card'
					? card.code === cardCode(meta)
					: normaliseEmail(card.buyerEmail) === normaliseEmail(recipient) && card.initialAmount === meta.amount
			);
			row.about = typeof meta.amount === 'number' ? formatCurrency(meta.amount, 'EUR', 'fr-FR') : '';
			// The receipt does not say which card it is for: two of the same amount cannot be told apart.
			const card = its.length === 1 ? its[0] : null;
			row.open = card
				? { href: `/admin/cartes-cadeaux/${card.id}`, label: 'Ouvrir la carte' }
				: { href: '/admin/cartes-cadeaux', label: 'Ouvrir les cartes cadeaux' };
			if (type === 'gift_card') {
				if (!card || card.status !== 'active') useless.add(row);
				// It went to one of the two; the address that is on neither side was corrected.
				else if (![card.recipientEmail, card.buyerEmail].some((email) => normaliseEmail(email) === normaliseEmail(recipient))) {
					row.blocked = 'Cette adresse n’est pas celle de la carte. Renvoyez-la depuis sa page.';
				} else row.blocked = giftCardResendRefusal(card, now);
			}
		} else if ((TEAM as string[]).includes(type)) {
			row.about = about(text(meta.eventTitle), text(meta.staffName) ?? text(meta.name));
			row.open = { href: `/admin/team?onglet=${type.startsWith('admin') ? 'admin' : 'staff'}`, label: 'Ouvrir Équipe' };
			if (holdsPasswordLink(type)) row.blocked = 'Renvoyez l’invitation depuis Équipe';
		} else if (type === 'dispute_alert') {
			const booking = bookingOf.get(reservationId ?? '');
			if (booking) {
				row.about = about(evening(booking), booking.guestEmail !== ANONYMISED_EMAIL && booking.guestName);
				row.open = { href: `/admin/reservations/${booking.id}`, label: 'Ouvrir la réservation' };
			}
		} else if (!isEmailKind(type) || type === 'contact_notification') {
			row.blocked = 'L’application n’envoie plus ce genre d’email.';
		}
	}
	return rows.filter((row) => !useless.has(row));
}

/** An email with a Ticket is sent as it was written: only while what it says is true. */
function ticketRefusal(
	type: string,
	writtenAt: Date,
	booking: { lastMovedAt: Date | null; timeZone: string },
	now: Date
): string | null {
	// A minute, because the two times do not come from the same clock.
	if (booking.lastMovedAt && booking.lastMovedAt.getTime() > writtenAt.getTime() + 60_000) {
		return 'La réservation a été déplacée depuis. Ouvrez-la et renvoyez le billet.';
	}
	// « Demain », « dans 3 jours ».
	if (type === 'event_reminder' && dayOf(writtenAt, booking.timeZone) !== dayOf(now, booking.timeZone)) {
		return 'Ce rappel compte les jours, et le compte n’est plus bon. Ouvrez la réservation et renvoyez le billet.';
	}
	return null;
}

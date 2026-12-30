import { createRequire } from 'node:module';
import { formatSeatingDate, formatSeatingTime } from '#lib/utils/event-time.ts';
import { env } from '../env';
import { staffLink } from '../app-urls.ts';
import { logger } from '#lib/server/logger.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { LINK_LASTS } from '#lib/utils/password-links.ts';
import { refundArrival } from '#lib/utils/deposit-refund.ts';
import { textablePhone } from '#lib/utils/phone.ts';
import { freedWords, mealName } from '#lib/utils/waitlist-words.ts';
import type { ServiceKind } from '#lib/utils/event-time.ts';
import type { RefundedReservationState } from '#lib/types/reservations.ts';
import type { NotifiedEvent } from './staff-notifications';

// An ES module has no `require` of its own. Not an `import`: Twilio's types are
// so many that the type check runs out of memory on them.
const require = createRequire(import.meta.url);

let twilioClient: any = null;

/**
 * Get or create Twilio client
 */
function getTwilioClient() {
	if (!twilioClient) {
		if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_API_KEY_SID || !env.TWILIO_API_KEY_SECRET || !env.TWILIO_PHONE_NUMBER) {
			throw new Error('Twilio is not configured');
		}

		const twilio = require('twilio');
		// region/edge route every request to that Twilio region (e.g. ie1 +
		// dublin for the EU); the API key must have been created there. Unset
		// = Twilio's default region (US1).
		twilioClient = twilio(env.TWILIO_API_KEY_SID, env.TWILIO_API_KEY_SECRET, {
			accountSid: env.TWILIO_ACCOUNT_SID,
			// An admin waits for the answer. Twilio's own limit is 30 seconds.
			timeout: 10_000,
			...(env.TWILIO_REGION ? { region: env.TWILIO_REGION } : {}),
			...(env.TWILIO_EDGE ? { edge: env.TWILIO_EDGE } : {}),
		});
	}

	return twilioClient;
}

/**
 * Check if Twilio SMS is enabled
 */
export function isTwilioEnabled(): boolean {
	return !!(
		env.TWILIO_ACCOUNT_SID &&
		env.TWILIO_API_KEY_SID &&
		env.TWILIO_API_KEY_SECRET &&
		env.TWILIO_PHONE_NUMBER
	);
}

/**
 * Send SMS via Twilio. True once Twilio has it, false where texts are off; a
 * text that Twilio refuses throws.
 */
export async function sendSMS(options: {
	to: string; // Phone number in E.164 format (e.g., +1234567890)
	message: string;
}): Promise<boolean> {
	if (!isTwilioEnabled()) {
		logger.info({ to: options.to }, '📱 SMS would be sent (Twilio not configured)');
		logger.info({ message: options.message }, 'SMS message content');
		return false;
	}

	try {
		const client = getTwilioClient();

		await client.messages.create({
			body: options.message,
			from: env.TWILIO_PHONE_NUMBER,
			to: options.to,
		});

		logger.info(`📱 SMS sent successfully to ${options.to}`);
		return true;
	} catch (error) {
		logger.error({ err: error }, '❌ Failed to send SMS');
		throw error;
	}
}

/** The basic SMS alphabet, with its second table (« € », brackets). */
const BASIC_LETTERS =
	/^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;

/** What stands for the signs it lacks and that are not a letter with an accent. */
const PLAIN: Record<string, string> = {
	'’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '\u2011': '-', '…': '...', '·': '.', '°': 'o', œ: 'oe', Œ: 'OE',
};

/**
 * A text is paid by the part: 153 characters each in the basic SMS alphabet,
 * 67 as soon as one sign is not in it, « ê », « ’ » or an emoji. So those are
 * written more simply: « Dîner d’été » leaves as « Diner d'été ». With a sign
 * that has no simple form, a name in Greek or in Arabic, nothing is changed.
 */
export function plainLetters(message: string): string {
	const plain = [...message.normalize('NFC').replace(/«\s*|\s*»/g, '"')]
		.map((sign) => {
			if (BASIC_LETTERS.test(sign)) return sign;
			if (/\s/.test(sign)) return ' ';
			return PLAIN[sign] ?? sign.normalize('NFD')[0];
		})
		.join('');
	return BASIC_LETTERS.test(plain) ? plain : message;
}

/**
 * Send a message to a number as it was typed. When no text can reach it,
 * nothing leaves (false) and the log says so: an email says the same.
 */
async function sendText(phone: string, message: string): Promise<boolean> {
	const to = textablePhone(phone);
	if (!to) {
		logger.warn('SMS not sent: the phone number on file cannot receive one');
		return false;
	}
	return sendSMS({ to, message: plainLetters(message) });
}

/**
 * The language a Guest-facing SMS is written in (issue 027): `fr` for
 * French, `en` or null for English, as in the guest emails (issue 026).
 */
type SmsLocale = 'fr' | 'en' | null;

/** An Event may be published with one of its titles missing (ADR 0008): the
 * SMS fall back to the other language's title, like the emails (026). */
function eventTitleOf(
	event: { titleEn?: string | null; titleFr?: string | null },
	lang: 'fr' | 'en'
): string {
	return lang === 'fr'
		? event.titleFr || event.titleEn || ''
		: event.titleEn || event.titleFr || '';
}

/** « dimanche 27 décembre à 19:30 », on the Event's clock (ADR 0006), never the server's. */
function dateAndTime(start: Date, timeZone: string, lang: 'fr' | 'en'): string {
	const date = formatSeatingDate(start, timeZone, lang, { weekday: 'long', day: 'numeric', month: 'long' });
	return `${date} ${lang === 'fr' ? 'à' : 'at'} ${formatSeatingTime(start, timeZone, lang)}`;
}

// The messages below start with Germinal: the number they come from tells nobody
// who is writing. Their words have none of the letters `plainLetters` changes.

/**
 * Send ticket confirmation SMS. False when no text could leave.
 */
export async function sendTicketConfirmationSMS(options: {
	phone: string;
	guestName: string;
	event: { titleEn?: string | null; titleFr?: string | null };
	sessionStartTime: Date;
	/** The Event's Time Zone. */
	timeZone: string;
	accessToken: string;
	/** Issue 027: the SMS is written in the Guest's language. */
	locale?: SmsLocale;
}): Promise<boolean> {
	const lang = options.locale ?? 'en';
	const seating = `${eventTitleOf(options.event, lang)}\n${dateAndTime(options.sessionStartTime, options.timeZone, lang)}`;
	const ticketUrl = `${env.PUBLIC_URL}/tickets/${options.accessToken}`;

	return sendText(
		options.phone,
		lang === 'fr'
			? `Germinal : bonjour ${options.guestName}, votre réservation est confirmée.

${seating}

Votre billet, à présenter à l'entrée : ${ticketUrl}`
			: `Germinal: hello ${options.guestName}, your booking is confirmed.

${seating}

Your ticket, to show at the entrance: ${ticketUrl}`
	);
}

/**
 * Send event reminder SMS
 */
export async function sendEventReminderSMS(options: {
	phone: string;
	guestName: string;
	event: { titleEn?: string | null; titleFr?: string | null };
	sessionStartTime: Date;
	/** The Event's Time Zone. */
	timeZone: string;
	accessToken: string;
	daysUntil: number;
	/** Issue 027: the SMS is written in the Guest's language. */
	locale?: SmsLocale;
}): Promise<void> {
	const lang = options.locale ?? 'en';
	const seating = `${eventTitleOf(options.event, lang)}\n${dateAndTime(options.sessionStartTime, options.timeZone, lang)}`;
	const ticketUrl = `${env.PUBLIC_URL}/tickets/${options.accessToken}`;
	const tomorrow = options.daysUntil === 1;

	await sendText(
		options.phone,
		lang === 'fr'
			? `Germinal : bonjour ${options.guestName}, nous vous attendons ${tomorrow ? 'demain' : `dans ${options.daysUntil} jours`}.

${seating}

Votre billet : ${ticketUrl}`
			: `Germinal: hello ${options.guestName}, we look forward to seeing you ${tomorrow ? 'tomorrow' : `in ${options.daysUntil} days`}.

${seating}

Your ticket: ${ticketUrl}`
	);
}

/**
 * Tell a Guest of the Waitlist. In both languages: the Waitlist does not keep
 * the one the Guest was reading. False when no text could leave.
 */
export async function sendWaitlistNotificationSMS(options: {
	phone: string;
	name: string;
	event: { id: string; titleEn?: string | null; titleFr?: string | null };
	/** The meal: « Dîner » or « Déjeuner ». */
	kind: ServiceKind;
	sessionStartTime: Date;
	/** The Event's Time Zone. */
	timeZone: string;
	/** Places free as it leaves: what the text says of them is true. Null without a limit. */
	free: number | null;
}): Promise<boolean> {
	const { event, sessionStartTime: start, timeZone } = options;
	const words = freedWords(options.free);
	return sendText(
		options.phone,
		`Germinal : bonjour ${options.name}. ${words.fr}
${words.en}

${eventTitleOf(event, 'fr')}
${mealName(options.kind, 'fr')}, ${dateAndTime(start, timeZone, 'fr')}

${env.PUBLIC_URL}/events/${event.id}`
	);
}

/**
 * Send ticket reminder SMS, with the email that brings the Ticket again:
 * « Renvoyer le billet » on a Reservation. A Guest without an email gets the
 * Ticket's link in the text. False when no text could leave.
 */
export async function sendTicketReminderSMS(options: {
	phone: string;
	name: string;
	event: { titleEn?: string | null; titleFr?: string | null };
	eventTime: Date;
	/** The Event's Time Zone. */
	timeZone: string;
	/** The Ticket to link to, when no email brings it. */
	accessToken?: string;
	/** Issue 027: the SMS is written in the Guest's language. */
	locale?: SmsLocale;
}): Promise<boolean> {
	const lang = options.locale ?? 'en';
	const seating = `${eventTitleOf(options.event, lang)}\n${dateAndTime(options.eventTime, options.timeZone, lang)}`;
	const ticketUrl = options.accessToken && `${env.PUBLIC_URL}/tickets/${options.accessToken}`;

	return sendText(
		options.phone,
		lang === 'fr'
			? `Germinal : bonjour ${options.name}, un rappel de votre réservation.

${seating}

${ticketUrl ? `Votre billet : ${ticketUrl}` : 'Votre billet vient de repartir par email.'}`
			: `Germinal: hello ${options.name}, a reminder of your booking.

${seating}

${ticketUrl ? `Your ticket: ${ticketUrl}` : 'We have just sent your ticket again by email.'}`
	);
}

/**
 * Send cancellation SMS (no refund involved, e.g. a comp Reservation or an
 * Admin cancellation with no payment attached)
 */
export async function sendCancellationSMS(options: {
	phone: string;
	name: string;
	event: { titleEn?: string | null; titleFr?: string | null };
	sessionStartTime: Date;
	/** The Event's Time Zone. */
	timeZone: string;
	/** Issue 027: the SMS is written in the Guest's language. */
	locale?: SmsLocale;
}): Promise<void> {
	const lang = options.locale ?? 'en';
	const seating = `${eventTitleOf(options.event, lang)}\n${dateAndTime(options.sessionStartTime, options.timeZone, lang)}`;

	await sendText(
		options.phone,
		lang === 'fr'
			? `Germinal : bonjour ${options.name}, votre réservation est annulée.

${seating}

Une question ? ${env.CONTACT_EMAIL}`
			: `Germinal: hello ${options.name}, your booking is cancelled.

${seating}

A question? ${env.CONTACT_EMAIL}`
	);
}

/**
 * Send refund SMS: with a cancellation, or for money given back on a
 * Reservation that stays as it is (`reservationState`).
 */
export async function sendRefundSMS(options: {
	phone: string;
	name: string;
	event: { titleEn?: string | null; titleFr?: string | null };
	amount: number;
	/** The part of it that went back on a gift card, not through the bank. */
	giftCardAmount?: number;
	currency: string;
	/** What becomes of the Reservation. Absent, it was cancelled. */
	reservationState?: RefundedReservationState;
	/** Issue 027: the SMS is written in the Guest's language. */
	locale?: SmsLocale;
}): Promise<void> {
	const lang = options.locale ?? 'en';
	const money = formatCurrency(options.amount, options.currency, lang === 'fr' ? 'fr-FR' : 'en-US');
	const state = options.reservationState ?? 'cancelled';
	const body =
		lang === 'fr'
			? {
					cancelled: `votre réservation a été annulée et ${money} a été remboursé.`,
					valid: `nous vous avons remboursé ${money}. Votre réservation reste valable.`,
					unmentioned: `nous vous avons remboursé ${money}.`,
				}[state]
			: {
					cancelled: `your reservation has been cancelled and ${money} has been refunded.`,
					valid: `we have refunded ${money}. Your reservation is still valid.`,
					unmentioned: `we have refunded ${money}.`,
				}[state];

	await sendText(
		options.phone,
		lang === 'fr'
			? `Germinal : bonjour ${options.name}, ${body}

${eventTitleOf(options.event, lang)}

${refundArrival(options, lang, 'Comptez 5 à 10 jours ouvrables pour le voir sur votre relevé.')}`
			: `Germinal: hello ${options.name}, ${body}

${eventTitleOf(options.event, lang)}

${refundArrival(options, lang, 'It may take 5-10 business days to appear on your statement.')}`
	);
}

/**
 * Send staff invitation SMS with password reset link
 */
export async function sendStaffInviteSMS(options: {
	phone: string;
	firstName: string;
	resetToken: string;
}): Promise<void> {
	const resetUrl = staffLink(`/staff/reset-password/${options.resetToken}`);

	await sendText(
		options.phone,
		`Germinal : bonjour ${options.firstName}, votre compte staff est ouvert.

Choisissez votre mot de passe (lien valable ${LINK_LASTS.invitation.said}) : ${resetUrl}

Ensuite, connectez-vous ici : ${staffLink('/staff')}`
	);
}

/**
 * Send staff password reset SMS
 */
export async function sendStaffPasswordResetSMS(options: {
	phone: string;
	resetToken: string;
}): Promise<void> {
	const resetUrl = staffLink(`/staff/reset-password/${options.resetToken}`);

	await sendText(
		options.phone,
		`Germinal : choisissez un nouveau mot de passe pour le portail staff (lien valable 24 heures) : ${resetUrl}

Si vous n'avez rien demandé, prévenez un administrateur.`
	);
}

/**
 * Send staff event assignment SMS
 */
export async function sendStaffAssignmentSMS(options: {
	phone: string;
	firstName: string;
	event: NotifiedEvent;
	roleName: string;
}): Promise<void> {
	const { firstName, event, roleName } = options;

	await sendText(
		options.phone,
		`Germinal : bonjour ${firstName}, vous travaillez sur cet événement.

${[event.title, event.dates].filter(Boolean).join(', ')}
Poste : ${roleName}

${staffLink(`/staff/events/${event.id}`)}`
	);
}

/**
 * Send staff task assignment SMS
 */
export async function sendTaskAssignmentSMS(options: {
	phone: string;
	firstName: string;
	event: NotifiedEvent;
	taskTitle: string;
	deadline: string | null;
}): Promise<void> {
	const { firstName, event, taskTitle, deadline } = options;

	await sendText(
		options.phone,
		`Germinal : bonjour ${firstName}, à faire pour ${event.title} :

${taskTitle}${deadline ? `\nPour le ${deadline}` : ''}

${staffLink('/staff/taches')}`
	);
}

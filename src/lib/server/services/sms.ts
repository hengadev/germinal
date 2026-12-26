import { formatSeatingDate, formatSeatingTime } from '#lib/utils/event-time.ts';
import { env } from '../env';
import { staffLink } from '../app-urls.ts';
import { logger } from '#lib/server/logger.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import type { RefundedReservationState } from '#lib/types/reservations.ts';
import type { NotifiedEvent } from './staff-notifications';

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
 * Send SMS via Twilio
 */
export async function sendSMS(options: {
	to: string; // Phone number in E.164 format (e.g., +1234567890)
	message: string;
}): Promise<void> {
	if (!isTwilioEnabled()) {
		logger.info({ to: options.to }, '📱 SMS would be sent (Twilio not configured)');
		logger.info({ message: options.message }, 'SMS message content');
		return;
	}

	try {
		const client = getTwilioClient();

		await client.messages.create({
			body: options.message,
			from: env.TWILIO_PHONE_NUMBER,
			to: options.to,
		});

		logger.info(`📱 SMS sent successfully to ${options.to}`);
	} catch (error) {
		logger.error({ err: error }, '❌ Failed to send SMS');
		throw error;
	}
}

/**
 * Format phone number to E.164 format
 * This is a simple implementation - consider using a library like libphonenumber-js
 */
export function formatPhoneNumber(phone: string): string {
	// Remove all non-numeric characters
	let cleaned = phone.replace(/\D/g, '');

	// If starts with 0 (local format), assume country code from env or default
	if (cleaned.startsWith('0')) {
		cleaned = cleaned.substring(1);
	}

	// Add + if not present
	if (!cleaned.startsWith('+')) {
		// Default to +1 (US) if no country code, but you should customize this
		cleaned = '+1' + cleaned;
	}

	return cleaned;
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

/**
 * Send ticket confirmation SMS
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
}): Promise<void> {
	const lang = options.locale ?? 'en';
	// On the Event's clock (ADR 0006), never the server's.
	const formattedDate = formatSeatingDate(options.sessionStartTime, options.timeZone, lang, {
		month: 'short',
		day: 'numeric',
	});
	const formattedTime = formatSeatingTime(options.sessionStartTime, options.timeZone, lang);

	const message =
		lang === 'fr'
			? `🎫 ${eventTitleOf(options.event, lang)}

Bonjour ${options.guestName} ! Vos billets sont confirmés.

📅 ${formattedDate} à ${formattedTime}

Vos billets : ${env.PUBLIC_URL}/tickets/${options.accessToken}

Présentez votre QR code à l'entrée. À bientôt !`
			: `🎫 ${eventTitleOf(options.event, lang)}

Hi ${options.guestName}! Your tickets are confirmed.

📅 ${formattedDate} at ${formattedTime}

View your tickets: ${env.PUBLIC_URL}/tickets/${options.accessToken}

Present your QR code at the entrance. See you there!`;

	await sendSMS({
		to: formatPhoneNumber(options.phone),
		message,
	});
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
	// On the Event's clock (ADR 0006), never the server's.
	const formattedDate = formatSeatingDate(options.sessionStartTime, options.timeZone, lang, {
		month: 'short',
		day: 'numeric',
	});
	const formattedTime = formatSeatingTime(options.sessionStartTime, options.timeZone, lang);

	const timePhrase =
		options.daysUntil === 1 ? 'tomorrow' : `in ${options.daysUntil} days`;
	const timePhraseFr =
		options.daysUntil === 1 ? 'demain' : `dans ${options.daysUntil} jours`;

	const message =
		lang === 'fr'
			? `🔔 Rappel : ${eventTitleOf(options.event, lang)}

Bonjour ${options.guestName} ! Votre événement a lieu ${timePhraseFr}.

📅 ${formattedDate} à ${formattedTime}

Vos billets : ${env.PUBLIC_URL}/tickets/${options.accessToken}`
			: `🔔 Reminder: ${eventTitleOf(options.event, lang)}

Hi ${options.guestName}! Your event is coming up ${timePhrase}.

📅 ${formattedDate} at ${formattedTime}

View your tickets: ${env.PUBLIC_URL}/tickets/${options.accessToken}`;

	await sendSMS({
		to: formatPhoneNumber(options.phone),
		message,
	});
}

/**
 * Send waitlist notification SMS
 */
export async function sendWaitlistNotificationSMS(options: {
	phone: string;
	name: string;
	eventTitle: string;
}): Promise<void> {
	const message = `🎉 Good news ${options.name}!

Tickets are now available for ${options.eventTitle}!

Book now: ${env.PUBLIC_URL}/events

This link is valid for 24 hours.`;

	await sendSMS({
		to: formatPhoneNumber(options.phone),
		message,
	});
}

/**
 * Send ticket reminder SMS (alias for sendEventReminderSMS with defaults)
 * This is used by the reservations service when resending ticket confirmations
 */
export async function sendTicketReminderSMS(options: {
	phone: string;
	name: string;
	event: { titleEn?: string | null; titleFr?: string | null };
	eventTime: Date;
	/** The Event's Time Zone. */
	timeZone: string;
	/** Issue 027: the SMS is written in the Guest's language. */
	locale?: SmsLocale;
}): Promise<void> {
	const lang = options.locale ?? 'en';
	// On the Event's clock (ADR 0006), never the server's.
	const formattedDate = formatSeatingDate(options.eventTime, options.timeZone, lang, {
		month: 'short',
		day: 'numeric',
	});
	const formattedTime = formatSeatingTime(options.eventTime, options.timeZone, lang);

	const message =
		lang === 'fr'
			? `🔔 Rappel billets : ${eventTitleOf(options.event, lang)}

Bonjour ${options.name} ! Voici un rappel pour votre événement à venir.

📅 ${formattedDate} à ${formattedTime}

N'oubliez pas vos billets ! À bientôt.`
			: `🔔 Ticket Reminder: ${eventTitleOf(options.event, lang)}

Hi ${options.name}! Here's a reminder for your upcoming event.

📅 ${formattedDate} at ${formattedTime}

Don't forget to bring your tickets! See you there.`;

	await sendSMS({
		to: formatPhoneNumber(options.phone),
		message,
	});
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
	// On the Event's clock (ADR 0006), never the server's.
	const formattedDate = formatSeatingDate(options.sessionStartTime, options.timeZone, lang, {
		month: 'short',
		day: 'numeric',
	});
	const formattedTime = formatSeatingTime(options.sessionStartTime, options.timeZone, lang);

	const message =
		lang === 'fr'
			? `Réservation annulée : ${eventTitleOf(options.event, lang)}

Bonjour ${options.name}, votre réservation du ${formattedDate} à ${formattedTime} a été annulée.

Une question ? Contactez-nous.`
			: `Reservation Cancelled: ${eventTitleOf(options.event, lang)}

Hi ${options.name}, your reservation for ${formattedDate} at ${formattedTime} has been cancelled.

Questions? Contact us.`;

	await sendSMS({
		to: formatPhoneNumber(options.phone),
		message,
	});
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

	const message =
		lang === 'fr'
			? `💳 Remboursement effectué : ${eventTitleOf(options.event, lang)}

Bonjour ${options.name}, ${body}

Comptez 5 à 10 jours ouvrables pour le voir sur votre relevé.`
			: `💳 Refund Processed: ${eventTitleOf(options.event, lang)}

Hi ${options.name}, ${body}

It may take 5-10 business days to appear on your statement.`;

	await sendSMS({
		to: formatPhoneNumber(options.phone),
		message,
	});
}

/**
 * Send staff invitation SMS with password reset link.
 * This text and the next one keep to the letters of the basic SMS alphabet (no
 * emoji, no « ê », no curly apostrophe): with any other, they take 5 parts, not 2.
 */
export async function sendStaffInviteSMS(options: {
    phone: string;
    firstName: string;
    resetToken: string;
}): Promise<void> {
    const resetUrl = staffLink(`/staff/reset-password/${options.resetToken}`);

    const message = `Germinal : bonjour ${options.firstName}, votre compte staff est ouvert.

Choisissez votre mot de passe (lien valable 24 heures) : ${resetUrl}

Ensuite, connectez-vous ici : ${staffLink('/staff')}`;

    await sendSMS({
        to: formatPhoneNumber(options.phone),
        message,
    });
}

/**
 * Send staff password reset SMS
 */
export async function sendStaffPasswordResetSMS(options: {
    phone: string;
    resetToken: string;
}): Promise<void> {
    const resetUrl = staffLink(`/staff/reset-password/${options.resetToken}`);

    const message = `Germinal : choisissez un nouveau mot de passe pour le portail staff (lien valable 24 heures) : ${resetUrl}

Si vous n'avez rien demandé, prévenez un administrateur.`;

    await sendSMS({
        to: formatPhoneNumber(options.phone),
        message,
    });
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

    const message = `Germinal : bonjour ${firstName}, vous êtes dans l’équipe de cet événement.

${[event.title, event.dates].filter(Boolean).join(', ')}
Rôle : ${roleName}

${staffLink(`/staff/events/${event.id}`)}`;

    await sendSMS({
        to: formatPhoneNumber(options.phone),
        message,
    });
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

    const message = `Germinal : bonjour ${firstName}, vous avez une nouvelle tâche pour ${event.title}.

${taskTitle}${deadline ? `\nÀ faire pour le ${deadline}` : ''}

${staffLink('/staff/taches')}`;

    await sendSMS({
        to: formatPhoneNumber(options.phone),
        message,
    });
}

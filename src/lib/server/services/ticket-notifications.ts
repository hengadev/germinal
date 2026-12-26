import { logger } from '#lib/server/logger.ts';
import type { Reservation } from '#lib/types/reservations.ts';
import type { eventSessions } from '../db/schema';
import { sendTicketConfirmationEmail } from './email';

/**
 * How a Ticket left, for whoever has to say so: true when it did, false when it
 * should have and did not, absent when this Guest is not reached that way.
 */
export interface TicketDelivery {
	email?: boolean;
	sms?: boolean;
}

/**
 * Send a confirmed Reservation's Ticket to its Guest: the confirmation email
 * (QR code, calendar links) if they gave an address, and the confirmation SMS
 * if they opted in and gave a phone number.
 *
 * Shared by every path that confirms a Guest's booking — the Stripe webhooks
 * (handleCheckoutSuccess / handlePaymentSuccess), a booking with no Deposit,
 * confirmed without Stripe (issue 025), and a Comp made ahead. Call it only
 * after the confirmation has been committed. It never throws: a failed send is
 * logged and the booking stands — the Ticket stays reachable via its access token.
 */
export async function sendTicketNotifications(
	reservation: Reservation & {
		eventSession: typeof eventSessions.$inferSelect & {
			event: {
				id: string;
				titleEn: string | null;
				titleFr: string | null;
				locationEn: string | null;
				locationFr?: string | null;
				timeZone: string;
				// The venue's name and address, and the Practical Info (issue 040),
				// carried by the confirmation email. The Event row is loaded in
				// full, so the optional TicketEmailData fields are all here.
				venueNameEn?: string | null;
				venueNameFr?: string | null;
				streetAddressEn?: string | null;
				streetAddressFr?: string | null;
				cityEn?: string | null;
				cityFr?: string | null;
				countryEn?: string | null;
				countryFr?: string | null;
				postalCode?: string | null;
				practicalInfoEn?: string | null;
				practicalInfoFr?: string | null;
			};
		};
	}
): Promise<TicketDelivery> {
	const delivery: TicketDelivery = {};
	// The Extras chosen at booking (issue 068), for the email's ticket lines.
	const { loadReservationExtras } = await import('./event-extras');
	const extras = await loadReservationExtras(reservation.id);

	try {
		await sendTicketConfirmationEmail({
			guestEmail: reservation.guestEmail,
			guestName: reservation.guestName,
			accessToken: reservation.accessToken,
			reservation,
			session: reservation.eventSession,
			event: reservation.eventSession.event,
			// Issue 026: the email is written in the Guest's language.
			locale: (reservation.locale as 'fr' | 'en' | null) ?? null,
			extras,
		});
		if (reservation.guestEmail) delivery.email = true;
	} catch (error) {
		delivery.email = false;
		logger.error({ err: error }, 'Failed to send ticket confirmation email');
	}

	if (reservation.guestPhone && reservation.notificationPreference !== 'email') {
		try {
			const { sendTicketConfirmationSMS } = await import('./sms');
			const left = await sendTicketConfirmationSMS({
				phone: reservation.guestPhone,
				guestName: reservation.guestName,
				event: reservation.eventSession.event,
				sessionStartTime: reservation.eventSession.startTime,
				timeZone: reservation.eventSession.event.timeZone,
				accessToken: reservation.accessToken,
				// Issue 027: the SMS is written in the Guest's language.
				locale: (reservation.locale as 'fr' | 'en' | null) ?? null,
			});
			if (left) delivery.sms = true;
		} catch (error) {
			delivery.sms = false;
			logger.error({ err: error }, 'Failed to send ticket confirmation SMS');
		}
	}

	return delivery;
}

/** By which way a Ticket can reach the Guest of a Reservation. */
import { isTwilioEnabled } from './sms';
import { textablePhone } from '#lib/utils/phone.ts';

/** The mobile a text can bring a Ticket to; null where texts are off, or with no such number. */
export const ticketMobile = (phone: string | null | undefined): string | null =>
	phone && isTwilioEnabled() ? textablePhone(phone) : null;

/** What would leave if the Ticket were sent now: the address, the number as typed. */
export function ticketWays(guest: {
	guestEmail: string | null;
	guestPhone: string | null;
	notificationPreference?: string | null;
}): { email: string | null; sms: string | null } {
	const email = guest.guestEmail || null;
	// Without an email, the text is all there is, whatever was preferred.
	const texts = ticketMobile(guest.guestPhone) && (!email || guest.notificationPreference !== 'email');
	return { email, sms: texts ? guest.guestPhone : null };
}

/**
 * Who hears from us when a Reservation is cancelled or refunded, and what the
 * sheets say of it beforehand. The server writes to the Guest by the same rule.
 *
 * Pure, so that the sheets and the server cannot disagree.
 */
import { textablePhone } from './phone.ts';
import type { DepositHeld } from './deposit-refund.ts';

/** The one word a sheet is told: never the address nor the number. */
export type GuestReach = 'email' | 'sms' | 'none';

export interface GuestContact {
	guestEmail: string | null;
	guestPhone: string | null;
	notificationPreference: string;
}

/** What a message about a cancellation or a refund leaves by: both, one or neither. */
export function guestChannels(guest: GuestContact): { email: boolean; sms: boolean } {
	return {
		email: Boolean(guest.guestEmail),
		sms: guest.notificationPreference !== 'email' && textablePhone(guest.guestPhone ?? '') !== null,
	};
}

export function guestReach(guest: GuestContact): GuestReach {
	const { email, sms } = guestChannels(guest);
	return email ? 'email' : sms ? 'sms' : 'none';
}

const UNTOLD = 'Le client ne sera pas prévenu : appelez-le.';

/** Above the button that moves: a Move sends no SMS, so a mobile alone tells nothing. */
export const moveNoticeFr = (reach: GuestReach, name: string): string =>
	reach === 'email' ? `${name} recevra un email avec le nouvel horaire.` : UNTOLD;

const CANCELLATION: Record<GuestReach, string> = {
	email: 'Cette annulation est définitive. Un email sera envoyé au client.',
	sms: 'Cette annulation est définitive. Un SMS sera envoyé au client.',
	none: `Cette annulation est définitive. ${UNTOLD}`,
};

/** Above the button that cancels. */
export const cancellationNoticeFr = (reach: GuestReach): string => CANCELLATION[reach];

/** Every wording it can take, for the height to keep. */
export const CANCELLATION_NOTICES_FR = Object.values(CANCELLATION);

const REFUND: Record<GuestReach, string> = {
	email: 'Le remboursement est définitif et le client reçoit un email.',
	sms: 'Le remboursement est définitif et le client reçoit un SMS.',
	none: `Le remboursement est définitif. ${UNTOLD}`,
};
/** Only a gift card that takes nothing back: nothing leaves, and nobody is written to. */
const BY_HAND = 'Rien ne part d’ici : ce montant sera à rendre autrement, et le client n’est pas prévenu.';

const after = (stays: boolean, sentence: string) => (stays ? `La réservation reste valable. ${sentence}` : sentence);

/** What a refund that cancels nothing does; `stays` when the Reservation is still valid. */
export function refundNoticeFr(reach: GuestReach, { stays, held }: { stays: boolean; held?: DepositHeld | null }): string {
	const byHand = held && held.lost > 0 && held.giftCard + held.bankCard === 0;
	return after(stays, byHand ? BY_HAND : REFUND[reach]);
}

/** Every wording it can take, for the height to keep. */
export const refundNoticesFr = (stays: boolean): string[] =>
	[...Object.values(REFUND), BY_HAND].map((sentence) => after(stays, sentence));

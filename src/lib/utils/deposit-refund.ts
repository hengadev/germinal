/**
 * Giving back a Deposit that a gift card, a bank card, or both paid: the
 * gift card first, up to what it paid, then the bank card. What a gift card
 * paid and can no longer take back is never promised: it is to be given
 * back otherwise, by hand.
 *
 * Pure, so the sheets say beforehand what the server will do.
 */
import { formatCurrency } from './currency.ts';

/** Why a gift card takes nothing back. `full`: it holds its first amount already. */
export type GiftCardRefusal = 'cancelled' | 'expired' | 'full';

/** What can still be given back of a Deposit, by where it goes, in minor units. */
export interface DepositHeld {
	/** Back on the gift card. */
	giftCard: number;
	/** Through Stripe. */
	bankCard: number;
	/** Paid by a gift card that can no longer take it. */
	lost: number;
	giftCardRefusal: GiftCardRefusal | null;
}

export function heldTotal(held: DepositHeld): number {
	return held.giftCard + held.bankCard + held.lost;
}

/** Where an amount goes back, in minor units. */
export interface RefundShares {
	giftCard: number;
	bankCard: number;
	/** To give back by hand. */
	otherwise: number;
}

export function splitRefund(held: DepositHeld, amount: number): RefundShares {
	const giftCard = Math.min(amount, held.giftCard);
	const bankCard = Math.min(amount - giftCard, held.bankCard);
	return { giftCard, bankCard, otherwise: Math.min(amount - giftCard - bankCard, held.lost) };
}

const REFUSAL_FR: Record<GiftCardRefusal, string> = {
	cancelled: 'annulée',
	expired: 'expirée',
	full: 'déjà pleine',
};

/** « Carte cadeau annulée : 35,00 € à rendre autrement. » */
export function owedOtherwiseFr(refusal: GiftCardRefusal | null, cents: number, currency: string): string {
	return `Carte cadeau ${REFUSAL_FR[refusal ?? 'cancelled']} : ${formatCurrency(cents, currency, 'fr-FR')} à rendre autrement.`;
}

/** « 20,00 € reviennent sur la carte cadeau, 23,20 € sur la carte bancaire. » Empty when all of it goes through Stripe. */
export function refundSharesFr(held: DepositHeld, amount: number, currency: string): string {
	const { giftCard, bankCard } = splitRefund(held, amount);
	const money = (cents: number) => formatCurrency(cents, currency, 'fr-FR');
	if (giftCard <= 0) return '';
	const onGiftCard = `${money(giftCard)} reviennent sur la carte cadeau`;
	return bankCard > 0 ? `${onGiftCard}, ${money(bankCard)} sur la carte bancaire.` : `${onGiftCard}.`;
}

/** What a cancellation does with what gift cards paid at the door, in minor units. */
export interface DoorCredit {
	/** Back on the cards used. */
	giftCard: number;
	/** What they can no longer take: to give back by hand. */
	lost: number;
	giftCardRefusal: GiftCardRefusal | null;
}

/** « 35,00 € reviennent sur la carte cadeau utilisée sur place. » */
export function backOnDoorCardFr(cents: number, currency: string): string {
	return `${formatCurrency(cents, currency, 'fr-FR')} reviennent sur la carte cadeau utilisée sur place.`;
}

/** What was collected on the terminal stays with the venue: nothing here gives it back. */
export function collectedOnSiteFr(cents: number, currency: string): string {
	return `Réglé sur place : ${formatCurrency(cents, currency, 'fr-FR')}. À rendre vous-même au client : l’app ne le fait pas.`;
}

/** What Stripe did not give back of a refund: still owed. */
export interface MissingRefund {
	/** In minor units. */
	amount: number;
	/** Stripe said no. Otherwise it did not answer, and nobody knows. */
	refused: boolean;
}

/** Who reads it: an Admin finishes in À traiter, the Staff cannot. */
export type RefundReader = 'admin' | 'staff';

/** What Stripe did not give back, and who has to finish. */
export function missingRefundFr(missing: MissingRefund, currency: string, reader: RefundReader): string {
	const money = formatCurrency(missing.amount, currency, 'fr-FR');
	if (reader === 'staff') {
		return missing.refused
			? `Le remboursement de ${money} n’est pas passé : prévenez un administrateur.`
			: `Stripe n’a pas répondu pour le remboursement de ${money} : prévenez un administrateur.`;
	}
	return missing.refused
		? `Stripe a refusé le remboursement de ${money} : il est à refaire dans À traiter.`
		: `Stripe n’a pas répondu pour le remboursement de ${money} : il est à vérifier dans À traiter.`;
}

/** What the Admin and the Staff read once a Reservation is cancelled. */
export function cancelledFr(
	result: {
		/** Really given back, in cents. */
		appliedAmount: number;
		owedOtherwise: number;
		giftCardRefusal: GiftCardRefusal | null;
		missing?: MissingRefund | null;
		door?: DoorCredit | null;
		currency: string;
	},
	reader: RefundReader
): string {
	const { appliedAmount, owedOtherwise, giftCardRefusal, missing, door, currency } = result;
	const rest = [
		...(owedOtherwise > 0 ? [owedOtherwiseFr(giftCardRefusal, owedOtherwise, currency)] : []),
		...(missing ? [missingRefundFr(missing, currency, reader)] : []),
		...(door && door.giftCard > 0 ? [backOnDoorCardFr(door.giftCard, currency)] : []),
		...(door && door.lost > 0 ? [owedOtherwiseFr(door.giftCardRefusal, door.lost, currency)] : []),
	];
	const done =
		appliedAmount > 0
			? `Réservation annulée, ${formatCurrency(appliedAmount, currency, 'fr-FR')} remboursés`
			: `Réservation annulée${rest.length > 0 ? '' : ', sans remboursement'}`;
	return rest.length > 0 ? `${done}. ${rest.join(' ')}` : done;
}

/**
 * When and where a Guest finds the money, for the emails and the texts.
 * `bankStatement` is the sentence of a message whose whole amount goes
 * through the bank; a gift card has its share at once.
 */
export function refundArrival(
	refund: { amount: number; giftCardAmount?: number; currency: string },
	lang: 'fr' | 'en',
	bankStatement: string
): string {
	const onGiftCard = refund.giftCardAmount ?? 0;
	if (onGiftCard <= 0) return bankStatement;
	const money = (cents: number) => formatCurrency(cents, refund.currency, lang === 'fr' ? 'fr-FR' : 'en-US');
	const rest = refund.amount - onGiftCard;
	if (lang === 'fr') {
		const available = `${money(onGiftCard)} sont de nouveau disponibles sur votre carte cadeau.`;
		return rest > 0
			? `${available} Comptez 5 à 10 jours ouvrés pour voir les ${money(rest)} restants sur votre relevé.`
			: available;
	}
	const available = `${money(onGiftCard)} is available again on your gift card.`;
	return rest > 0
		? `${available} It may take 5-10 business days for the remaining ${money(rest)} to appear on your statement.`
		: available;
}

/**
 * État partagé de la feuille « Modifier le nombre » (issue 048) : la page
 * du portail Staff est rendue deux fois (mobile et bureau), la feuille
 * passe donc par ce module plutôt que par des props. `target` null =
 * fermée. Le formulaire vit dans la carte de chaque partie.
 */
import type { DepositHeld } from '#lib/utils/deposit-refund.ts';
import type { RefundPolicy } from '#lib/utils/refund-policy.ts';

export interface PartySizeTarget {
	reservationId: string;
	guestName: string | null;
	quantity: number;
	/** L'heure de la Séance, « 12 h 30 » — ce que montre la carte. */
	seatingLabel: string;
	/** total_amount, en centimes. */
	total: number;
	/** The Extras' share of the total (issue 068). */
	extrasTotal?: number;
	/** The Extras bought: their quantities do not follow the number. */
	extras?: { nameFr: string; quantity: number }[];
	/** balance_amount, en centimes. */
	balance: number;
	/** Déjà payé sur place, en centimes : sur le terminal, et par carte cadeau. */
	balanceSettledAmount: number;
	giftCardPaidAtDoor: number;
	/** L'acompte payé en ligne, remboursements déduits, en centimes. */
	depositPaid: number;
	/** Où il retournerait ; absent sans la permission de rembourser. */
	depositHeld?: DepositHeld;
	/** Personnes déjà arrivées. */
	checkedIn: number;
	isComp: boolean;
	/** L'invité a une adresse : le changement lui envoie un email. */
	hasEmail?: boolean;
	currency: string;
	/** Places encore libres sur la Séance (null : pas de limite). */
	availableCapacity: number | null;
	refundPolicy: RefundPolicy | null;
	/** ISO : le début de la Séance. */
	seatingStart: string;
	/** La permission « Annuler et rembourser » : sans elle, la suppression
	 * s'arrête au solde et aucun remboursement n'est proposé. */
	canRefund: boolean;
}

export const partySizeForm = $state({ target: null as PartySizeTarget | null });

/** Ouvre la feuille sur une partie. */
export function openPartySize(target: PartySizeTarget): void {
	partySizeForm.target = target;
}

export function closePartySize(): void {
	partySizeForm.target = null;
}

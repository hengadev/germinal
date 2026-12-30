// One meaning for each colour: green is done well, yellow is waiting for
// someone, red needs action now, grey is closed or not applicable.

export type Look = 'good' | 'waiting' | 'act' | 'over';

export type Badge = { text: string; look: Look; class: string };

export const LOOK_CLASS: Record<Look, string> = {
	good: 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300',
	waiting: 'bg-yellow-50 dark:bg-yellow-950 text-yellow-700 dark:text-yellow-300',
	act: 'bg-red-50 dark:bg-red-950 text-red-700 dark:text-red-300',
	over: 'bg-muted text-foreground-alt'
};

const badge = (text: string, look: Look): Badge => ({ text, look, class: LOOK_CLASS[look] });

export function reservationBadge(status: string): Badge {
	switch (status) {
		case 'confirmed':
			return badge('Confirmée', 'good');
		case 'pending':
			return badge('En attente', 'waiting');
		case 'cancelled':
			return badge('Annulée', 'over');
		case 'expired':
			return badge('Expirée', 'over');
		default:
			return badge(status, 'over');
	}
}

/** An expired Reservation that nobody paid is not a failed payment: it is closed. */
export function paymentBadge(status: string, reservationStatus?: string): Badge {
	if (reservationStatus === 'expired' && status === 'pending') return badge('Non payé', 'over');
	switch (status) {
		case 'succeeded':
			return badge('Payé', 'good');
		case 'pending':
			return badge('En attente', 'waiting');
		case 'processing':
			return badge('En cours', 'waiting');
		case 'failed':
			return badge('Échoué', 'act');
		case 'refunded':
			return badge('Remboursé', 'over');
		case 'partially_refunded':
			return badge('Partiellement remboursé', 'over');
		case 'gift_card':
			return badge('Carte cadeau', 'good');
		default:
			return badge('Aucun', 'over');
	}
}

export function paymentLabel(status: string, reservationStatus?: string): string {
	return paymentBadge(status, reservationStatus).text;
}

export type GiftCardState = 'active' | 'used_up' | 'expired' | 'cancelled';

export function giftCardBadge(state: GiftCardState): Badge {
	switch (state) {
		case 'active':
			return badge('Active', 'good');
		case 'used_up':
			return badge('Épuisée', 'over');
		case 'expired':
			return badge('Expirée', 'over');
		case 'cancelled':
			return badge('Annulée', 'over');
	}
}

export function requestBadge(status: string): Badge {
	switch (status) {
		case 'new':
			return badge('Nouvelle', 'waiting');
		case 'discussing':
			return badge('En discussion', 'waiting');
		case 'quote_sent':
			return badge('Devis envoyé', 'waiting');
		case 'confirmed':
			return badge('Confirmée', 'good');
		case 'lost':
			return badge('Perdue', 'over');
		default:
			return badge(status, 'over');
	}
}

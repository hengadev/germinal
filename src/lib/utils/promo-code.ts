/** What is typed for a promo code that takes a share off: a whole number, never a cut one. */
export function readPercent(text: string): { percent: number } | { error: string } {
	const written = /^(\d+)(?:\s*%)?$/.exec(text.trim());
	if (!written) return { error: 'Écrivez un pourcentage entier, par exemple 15.' };
	const percent = Number(written[1]);
	if (percent < 1 || percent > 100) return { error: 'Le pourcentage va de 1 à 100.' };
	return { percent };
}

export type PromoStanding = 'active' | 'off' | 'expired' | 'used-up';

export const PROMO_STANDING_FR: Record<PromoStanding, string> = {
	active: 'Actif',
	off: 'Désactivé',
	expired: 'Expiré',
	'used-up': 'Épuisé',
};

/** What a code and its coupon each set as an end and as a number of uses. */
interface Limits {
	expiresAt?: Date | string | null;
	maxRedemptions?: number | null;
	redemptionCount: number;
}

/**
 * Where a code stands. The page and the server ask it the same way, so that a code is offered
 * back only when it can come back: one that has ended or is used up says so, switched off or not.
 */
export function promoStanding(code: Limits & { active: boolean; coupon: Partial<Limits> }, now = new Date()): PromoStanding {
	const both = [code, code.coupon];
	if (both.some(({ expiresAt }) => expiresAt && new Date(expiresAt) < now)) return 'expired';
	if (both.some(({ maxRedemptions, redemptionCount }) => maxRedemptions != null && (redemptionCount ?? 0) >= maxRedemptions)) return 'used-up';
	return code.active ? 'active' : 'off';
}

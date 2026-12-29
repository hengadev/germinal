import { describe, it, expect } from 'vitest';
import { PROMO_STANDING_FR, promoStanding } from '../../../src/lib/utils/promo-code';

describe('where a promo code stands', () => {
	const now = new Date('2026-12-29T12:00:00Z');
	const past = '2026-12-29T11:59:00Z';
	const code = { active: true, expiresAt: null, maxRedemptions: null, redemptionCount: 0, coupon: { expiresAt: null, maxRedemptions: null, redemptionCount: 0 } };

	it.each([
		['Actif', {}],
		['Désactivé', { active: false }],
		['Expiré', { expiresAt: past }],
		['Expiré', { active: false, coupon: { expiresAt: past } }],
		['Épuisé', { maxRedemptions: 3, redemptionCount: 3 }],
		['Épuisé', { active: false, coupon: { maxRedemptions: 1, redemptionCount: 1 } }],
		['Actif', { maxRedemptions: 3, redemptionCount: 2, expiresAt: '2026-12-29T12:01:00Z' }],
	])('is « %s » with %o', (words, changed) => {
		expect(PROMO_STANDING_FR[promoStanding({ ...code, ...changed }, now)]).toBe(words);
	});
});

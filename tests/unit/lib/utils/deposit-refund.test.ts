import { describe, expect, it } from 'vitest';
import { cancelledFr, owedOtherwiseFr, splitRefund } from '../../../../src/lib/utils/deposit-refund.ts';

const plain = (text: string) => text.replace(/\s/g, ' ');

describe('splitRefund', () => {
	const both = { giftCard: 3000, bankCard: 3000, lost: 0, giftCardRefusal: null };

	it('gives back on the gift card first, the rest on the bank card', () => {
		expect(splitRefund(both, 1000)).toEqual({ giftCard: 1000, bankCard: 0, otherwise: 0 });
		expect(splitRefund(both, 3500)).toEqual({ giftCard: 3000, bankCard: 500, otherwise: 0 });
	});

	it('never gives back more than what was paid', () => {
		expect(splitRefund(both, 9000)).toEqual({ giftCard: 3000, bankCard: 3000, otherwise: 0 });
	});

	it('leaves to be given back otherwise only what the bank card cannot take', () => {
		const lost = { giftCard: 0, bankCard: 3000, lost: 3000, giftCardRefusal: 'cancelled' as const };
		expect(splitRefund(lost, 2000)).toEqual({ giftCard: 0, bankCard: 2000, otherwise: 0 });
		expect(splitRefund(lost, 3500)).toEqual({ giftCard: 0, bankCard: 3000, otherwise: 500 });
	});
});

describe('what the Admin and the Staff read', () => {
	it('says why, and how much', () => {
		expect(plain(owedOtherwiseFr('cancelled', 3500, 'EUR'))).toBe('Carte cadeau annulée : 35,00 € à rendre autrement.');
		expect(plain(owedOtherwiseFr('expired', 3500, 'EUR'))).toBe('Carte cadeau expirée : 35,00 € à rendre autrement.');
	});

	it('never says « sans remboursement » when money is still to be given back', () => {
		const result = { appliedAmount: 0, owedOtherwise: 0, giftCardRefusal: null, currency: 'EUR' };
		expect(cancelledFr(result, 'admin')).toBe('Réservation annulée, sans remboursement');
		expect(plain(cancelledFr({ ...result, owedOtherwise: 3500, giftCardRefusal: 'cancelled' }, 'staff'))).toBe(
			'Réservation annulée. Carte cadeau annulée : 35,00 € à rendre autrement.'
		);
		expect(plain(cancelledFr({ ...result, appliedAmount: 1000, owedOtherwise: 500, giftCardRefusal: 'cancelled' }, 'staff'))).toBe(
			'Réservation annulée, 10,00 € remboursés. Carte cadeau annulée : 5,00 € à rendre autrement.'
		);
	});

	it('says what Stripe did not give back, and who has to finish', () => {
		const missing = { amount: 4000, refused: true };
		const result = { appliedAmount: 0, owedOtherwise: 0, giftCardRefusal: null, missing, currency: 'EUR' };
		expect(plain(cancelledFr(result, 'admin'))).toBe(
			'Réservation annulée. Stripe a refusé le remboursement de 40,00 € : il est à refaire dans À traiter.'
		);
		expect(plain(cancelledFr(result, 'staff'))).toBe(
			'Réservation annulée. Le remboursement de 40,00 € n’est pas passé : prévenez un administrateur.'
		);
	});

	it('names what was really given back when only a part went through', () => {
		const result = { appliedAmount: 1000, owedOtherwise: 500, giftCardRefusal: 'expired' as const, missing: { amount: 2500, refused: true }, currency: 'EUR' };
		expect(plain(cancelledFr(result, 'admin'))).toBe(
			'Réservation annulée, 10,00 € remboursés. Carte cadeau expirée : 5,00 € à rendre autrement. Stripe a refusé le remboursement de 25,00 € : il est à refaire dans À traiter.'
		);
	});

	it('does not say « refusé » when Stripe did not answer', () => {
		const result = { appliedAmount: 0, owedOtherwise: 0, giftCardRefusal: null, missing: { amount: 4000, refused: false }, currency: 'EUR' };
		expect(plain(cancelledFr(result, 'admin'))).toBe(
			'Réservation annulée. Stripe n’a pas répondu pour le remboursement de 40,00 € : il est à vérifier dans À traiter.'
		);
		expect(plain(cancelledFr(result, 'staff'))).toBe(
			'Réservation annulée. Stripe n’a pas répondu pour le remboursement de 40,00 € : prévenez un administrateur.'
		);
	});
});

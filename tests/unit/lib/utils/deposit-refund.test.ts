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
		expect(cancelledFr(result)).toBe('Réservation annulée, sans remboursement');
		expect(plain(cancelledFr({ ...result, owedOtherwise: 3500, giftCardRefusal: 'cancelled' }))).toBe(
			'Réservation annulée. Carte cadeau annulée : 35,00 € à rendre autrement.'
		);
		expect(plain(cancelledFr({ ...result, appliedAmount: 1000, owedOtherwise: 500, giftCardRefusal: 'cancelled' }))).toBe(
			'Réservation annulée, 10,00 € remboursés. Carte cadeau annulée : 5,00 € à rendre autrement.'
		);
	});
});

import { describe, expect, it } from 'vitest';
import {
	giftCardBadge,
	paymentBadge,
	paymentLabel,
	requestBadge,
	reservationBadge,
	LOOK_CLASS
} from '../../../src/lib/utils/status-looks.ts';

describe('reservation status', () => {
	it.each([
		['confirmed', 'Confirmée', 'good'],
		['pending', 'En attente', 'waiting'],
		['cancelled', 'Annulée', 'over'],
		['expired', 'Expirée', 'over']
	] as const)('%s reads %s and looks %s', (status, text, look) => {
		const b = reservationBadge(status);
		expect(b.text).toBe(text);
		expect(b.look).toBe(look);
		expect(b.class).toBe(LOOK_CLASS[look]);
	});
});

describe('payment status', () => {
	it.each([
		['succeeded', 'Payé', 'good'],
		['pending', 'En attente', 'waiting'],
		['processing', 'En cours', 'waiting'],
		['failed', 'Échoué', 'act'],
		['refunded', 'Remboursé', 'over'],
		['partially_refunded', 'Partiellement remboursé', 'over'],
		['gift_card', 'Carte cadeau', 'good']
	] as const)('%s reads %s and looks %s', (status, text, look) => {
		expect(paymentBadge(status)).toMatchObject({ text, look });
	});

	it('an unpaid payment of an expired Reservation reads Non payé, grey', () => {
		expect(paymentBadge('pending', 'expired')).toMatchObject({ text: 'Non payé', look: 'over' });
		expect(paymentLabel('pending', 'expired')).toBe('Non payé');
	});

	it('keeps the waiting look for a pending payment of a live Reservation', () => {
		expect(paymentBadge('pending', 'pending')).toMatchObject({ text: 'En attente', look: 'waiting' });
	});
});

describe('gift card and request status', () => {
	it.each([
		['active', 'Active', 'good'],
		['used_up', 'Épuisée', 'over'],
		['expired', 'Expirée', 'over'],
		['cancelled', 'Annulée', 'over']
	] as const)('gift card %s reads %s and looks %s', (state, text, look) => {
		expect(giftCardBadge(state)).toMatchObject({ text, look });
	});

	it.each([
		['new', 'Nouvelle', 'waiting'],
		['discussing', 'En discussion', 'waiting'],
		['quote_sent', 'Devis envoyé', 'waiting'],
		['confirmed', 'Confirmée', 'good'],
		['lost', 'Perdue', 'over']
	] as const)('request %s reads %s and looks %s', (status, text, look) => {
		expect(requestBadge(status)).toMatchObject({ text, look });
	});

	it('never uses red for a closed state', () => {
		for (const b of [giftCardBadge('cancelled'), giftCardBadge('used_up'), requestBadge('lost')]) {
			expect(b.class).not.toContain('red');
		}
	});
});

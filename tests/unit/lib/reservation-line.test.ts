import { describe, expect, it } from 'vitest';
import { lineState, type LineSource } from '../../../src/lib/utils/reservation-line.ts';

const line = (changes: Partial<LineSource> = {}) =>
	lineState({ status: 'confirmed', currency: 'EUR', paymentStatus: 'succeeded', balanceAmount: 0, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, ...changes });
const text = (changes?: Partial<LineSource>) => line(changes).text.replace(/\s/g, ' ');

describe('what the end of a Reservation’s line says', () => {
	it('is quiet when all is paid', () => {
		expect(line()).toEqual({ text: 'Payé', tone: 'quiet' });
		expect(text({ paymentStatus: 'gift_card' })).toBe('Carte cadeau');
	});

	it('says what is left to collect, less what was paid at the door', () => {
		expect(text({ balanceAmount: 14000 })).toBe('Reste 140,00 €');
		expect(line({ balanceAmount: 14000 }).tone).toBe('ink');
		expect(text({ balanceAmount: 14000, giftCardPaidAtDoor: 4000 })).toBe('Reste 100,00 €');
		expect(text({ paymentStatus: 'none', balanceAmount: 11000 })).toBe('Reste 110,00 €');
	});

	it('says the balance is settled once nothing is left of it', () => {
		expect(line({ balanceAmount: 14000, balanceSettledAmount: 14000, balanceSettledAt: '2026-12-30T19:00:00Z' })).toEqual({ text: 'Solde réglé', tone: 'quiet' });
	});

	it('says first that the booking no longer stands, or waits', () => {
		expect(line({ status: 'cancelled', paymentStatus: 'refunded', balanceAmount: 14000 })).toEqual({ text: 'Annulée', tone: 'quiet' });
		expect(line({ status: 'expired', paymentStatus: 'pending' })).toEqual({ text: 'Expirée', tone: 'quiet' });
		expect(line({ status: 'pending', paymentStatus: 'pending' })).toEqual({ text: 'En attente', tone: 'ink' });
	});

	it('says an invitation owes nothing', () => {
		expect(line({ isComp: true, paymentStatus: 'none', balanceAmount: 14000 })).toEqual({ text: 'Invitation', tone: 'quiet' });
	});

	it('says a payment that is not simply made before what is left, in red when it failed', () => {
		expect(line({ paymentStatus: 'partially_refunded', balanceAmount: 1000 })).toEqual({ text: 'Partiellement remboursé', tone: 'ink' });
		expect(line({ paymentStatus: 'processing', balanceAmount: 1000 }).text).toBe('En cours');
		expect(line({ paymentStatus: 'failed' })).toEqual({ text: 'Échoué', tone: 'act' });
	});
});

import { describe, it, expect } from 'vitest';
import { partySizeChangedFr, quotePartySize } from '../../../../src/lib/utils/party-size';

// A standard party: 4 Guests at 25.00, Deposit 50.00 paid, Balance 50.00.
const base = {
	quantity: 4,
	total: 10000,
	depositPaid: 5000,
	balance: 5000,
	balanceSettledAmount: 0,
	giftCardPaidAtDoor: 0,
	isComp: false,
	checkedIn: 0,
	status: 'confirmed',
};

/** Nothing was paid on site: the whole new Balance is to collect. */
const nothingPaid = (toCollect: number) => ({
	alreadyPaid: 0,
	toCollect,
	giftCardCredit: 0,
	toGiveBack: 0,
	balanceSettledAmount: 0,
});

describe('quotePartySize', () => {
	it('adds Guests: total and Balance grow, the Deposit is unchanged', () => {
		const r = quotePartySize(base, 6);
		expect(r).toEqual({
			ok: true,
			quote: { quantity: 6, total: 15000, balance: 10000, onSite: nothingPaid(10000), overPaid: 0, pricePerGuest: 2500, overPaidRefund: null },
		});
	});

	it('removes Guests within the Balance: both shrink, never below 0', () => {
		const r = quotePartySize(base, 3);
		expect(r).toEqual({
			ok: true,
			quote: { quantity: 3, total: 7500, balance: 2500, onSite: nothingPaid(2500), overPaid: 0, pricePerGuest: 2500, overPaidRefund: null },
		});
	});

	it('removal down to the Balance exactly lands at 0', () => {
		// Two Guests off eat the 50.00 Balance exactly.
		const r = quotePartySize(base, 2);
		expect(r.ok && r.quote.balance).toBe(0);
		expect(r.ok && r.quote.total).toBe(5000);
	});

	it('a removal that over-pays is allowed, and says by how much', () => {
		// Down to 1 Guest: total 2500 < the 5000 Deposit paid → 2500 over-paid.
		const r = quotePartySize(base, 1);
		expect(r).toEqual({
			ok: true,
			quote: { quantity: 1, total: 2500, balance: 0, onSite: nothingPaid(0), overPaid: 2500, pricePerGuest: 2500, overPaidRefund: null },
		});
	});

	it('a Comp: only the quantity changes, every amount stays 0', () => {
		const r = quotePartySize(
			{ ...base, total: 0, depositPaid: 0, balance: 0, isComp: true },
			7
		);
		expect(r).toEqual({
			ok: true,
			quote: { quantity: 7, total: 0, balance: 0, onSite: nothingPaid(0), overPaid: 0, pricePerGuest: 0, overPaidRefund: null },
		});
	});

	it('a Promo Code discount carries over: the price per Guest is total ÷ quantity', () => {
		// 4 Guests, total 8000 after a discount: 20.00 per Guest.
		const r = quotePartySize({ ...base, total: 8000, balance: 0 }, 5);
		expect(r).toEqual({
			ok: true,
			quote: { quantity: 5, total: 10000, balance: 2000, onSite: nothingPaid(2000), overPaid: 0, pricePerGuest: 2000, overPaidRefund: null },
		});
	});

	it('refuses below the Guests already checked in', () => {
		const r = quotePartySize({ ...base, checkedIn: 3 }, 2);
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error).toContain('3');
	});

	it('refuses below 1', () => {
		expect(quotePartySize(base, 0).ok).toBe(false);
		expect(quotePartySize(base, -2).ok).toBe(false);
		expect(quotePartySize(base, 2.5).ok).toBe(false);
	});

	it('refuses a Reservation that is not confirmed', () => {
		const r = quotePartySize({ ...base, status: 'cancelled' }, 5);
		expect(r.ok).toBe(false);
	});

	it('the same quantity is a no-op quote', () => {
		const r = quotePartySize(base, 4);
		expect(r).toEqual({
			ok: true,
			quote: { quantity: 4, total: 10000, balance: 5000, onSite: nothingPaid(5000), overPaid: 0, pricePerGuest: 2500, overPaidRefund: null },
		});
	});
});

// Issue 047: the over-paid refund suggestion, one per Refund Policy kind.
const seatingStart = new Date('2030-05-01T19:00:00Z');
const now = new Date('2030-04-30T19:00:00Z'); // 24 h before the Seating
const withPolicy = (policy: object) => ({ ...base, refundPolicy: policy as never, seatingStart, now });

describe('quotePartySize over-paid refund', () => {
	it('a rule-based policy applies its tier to the over-paid amount', () => {
		// Full refund until 24 h before, 50 % until 12 h: exactly 24 h left → 100 %.
		const policy = { type: 'rules', textEn: null, textFr: null, tiers: [{ hoursBefore: 24, percent: 100 }, { hoursBefore: 12, percent: 50 }] };
		const r = quotePartySize(withPolicy(policy), 1);
		expect(r.ok && r.quote.overPaid).toBe(2500);
		expect(r.ok && r.quote.overPaidRefund?.amount).toBe(2500);
		expect(r.ok && r.quote.overPaidRefund?.reasonFr).toContain('Palier appliqué');
		expect(r.ok && r.quote.overPaidRefund?.reasonFr).toContain('24');
	});

	it('a rule-based policy can suggest less than the over-paid amount', () => {
		// 50 % until 12 h before, 25 h left → 50 % of the 2500 over-paid.
		const policy = { type: 'rules', textEn: null, textFr: null, tiers: [{ hoursBefore: 12, percent: 50 }] };
		const r = quotePartySize(withPolicy(policy), 1);
		expect(r.ok && r.quote.overPaidRefund?.amount).toBe(1250);
	});

	it('too late per the rules: 0 suggested', () => {
		const policy = { type: 'rules', textEn: null, textFr: null, tiers: [{ hoursBefore: 48, percent: 100 }] };
		const r = quotePartySize(withPolicy(policy), 1);
		expect(r.ok && r.quote.overPaidRefund).toEqual({
			amount: 0,
			reasonFr: expect.stringContaining('Trop tard'),
		});
	});

	it('a manual policy pre-fills the whole over-paid amount', () => {
		const policy = { type: 'manual', textEn: null, textFr: 'Sur décision', tiers: [] };
		const r = quotePartySize(withPolicy(policy), 1);
		expect(r.ok && r.quote.overPaidRefund).toEqual({
			amount: 2500,
			reasonFr: 'Politique manuelle : le montant du remboursement est à décider',
		});
	});

	it('amounts already refunded shrink the over-paid amount', () => {
		// 1000 of the Deposit already refunded: depositPaid 4000, so down to
		// 1 Guest (total 2500) only 1500 is over-paid.
		const policy = { type: 'manual', textEn: null, textFr: null, tiers: [] };
		const r = quotePartySize({ ...withPolicy(policy), depositPaid: 4000 }, 1);
		expect(r.ok && r.quote.overPaid).toBe(1500);
		expect(r.ok && r.quote.overPaidRefund?.amount).toBe(1500);
	});

	it('without a policy the change is still allowed, without a suggestion', () => {
		const r = quotePartySize(base, 1);
		expect(r.ok && r.quote.overPaidRefund).toBeNull();
	});
});

describe('quotePartySize allowOverPay (048)', () => {
	// Down to 2 Guests: total 5000, Balance 0, 0 over-paid — allowed.
	// Down to 1 Guest: total 2500, 2500 over-paid.

	it('refuses an over-paid removal when over-pay is not allowed', () => {
		const r = quotePartySize({ ...base, allowOverPay: false }, 1);
		expect(r).toEqual({
			ok: false,
			error: expect.stringContaining('« Annuler et rembourser »'),
		});
	});

	it('still allows a removal within the Balance, and additions', () => {
		expect(quotePartySize({ ...base, allowOverPay: false }, 2).ok).toBe(true);
		expect(quotePartySize({ ...base, allowOverPay: false }, 6).ok).toBe(true);
	});
});

describe('quotePartySize next to what was already paid on site', () => {
	// 85.00 a Guest, everything on site.
	const party = (quantity: number, paid: { balanceSettledAmount?: number; giftCardPaidAtDoor?: number }) => ({
		...base,
		quantity,
		total: quantity * 8500,
		depositPaid: 0,
		balance: quantity * 8500,
		...paid,
	});
	const onSite = (r: ReturnType<typeof quotePartySize>) => (r.ok ? r.quote.onSite : null);

	it('a settled party that grows owes the difference', () => {
		const r = quotePartySize(party(3, { balanceSettledAmount: 25500 }), 4);
		expect(r.ok && r.quote.balance).toBe(34000);
		expect(onSite(r)).toMatchObject({ alreadyPaid: 25500, toCollect: 8500, toGiveBack: 0 });
	});

	it('a settled party that shrinks gets the difference back', () => {
		const r = quotePartySize(party(4, { balanceSettledAmount: 34000 }), 2);
		expect(onSite(r)).toMatchObject({ alreadyPaid: 34000, toCollect: 0, toGiveBack: 17000, balanceSettledAmount: 17000 });
	});

	it('a party settled with a gift card gets the difference back on the card', () => {
		const r = quotePartySize(party(4, { giftCardPaidAtDoor: 34000 }), 2);
		expect(onSite(r)).toMatchObject({ toCollect: 0, giftCardCredit: 17000, toGiveBack: 0 });
	});

	it('a part paid with a gift card is taken off what a bigger party owes', () => {
		// 2 Guests, 130.00 due, 35.00 paid with a card; a third Guest at 85.00.
		const r = quotePartySize(
			{ ...base, quantity: 2, total: 17000, depositPaid: 4000, balance: 13000, giftCardPaidAtDoor: 3500 },
			3
		);
		expect(r.ok && r.quote.balance).toBe(21500);
		expect(onSite(r)).toMatchObject({ alreadyPaid: 3500, toCollect: 18000 });
	});

	it('going past the Balance gives back all of it, and the Deposit over-paid is apart', () => {
		const r = quotePartySize({ ...base, balanceSettledAmount: 5000 }, 1);
		expect(r.ok && r.quote.overPaid).toBe(2500);
		expect(onSite(r)).toMatchObject({ toCollect: 0, toGiveBack: 5000, balanceSettledAmount: 0 });
	});
});

describe('partySizeChangedFr', () => {
	it('repeats what the sheet said, then the refund and the seats beyond capacity', () => {
		const onSite = { alreadyPaid: 25500, toCollect: 8500, giftCardCredit: 0, toGiveBack: 0, balanceSettledAmount: 25500 };
		const text = partySizeChangedFr({ quantity: 4, onSite, currency: 'EUR', refunded: 2500, overflow: 1 }, 'admin');
		expect(text.replace(/[\u00a0\u202f]/g, ' ')).toBe(
			'Nombre modifié : 4 personnes. Déjà réglé : 255,00 € · À encaisser en plus : 85,00 € · 25,00 € remboursés — 1 place au-delà de la capacité'
		);
	});

	const nothingOnSite = { alreadyPaid: 0, toCollect: 0, giftCardCredit: 0, toGiveBack: 0, balanceSettledAmount: 0 };
	const said = (change: object, reader: 'admin' | 'staff') =>
		partySizeChangedFr(
			{ quantity: 1, onSite: nothingOnSite, currency: 'EUR', refunded: 0, overflow: 0, missing: { amount: 1500, refused: true }, ...change },
			reader
		).replace(/[\u00a0\u202f]/g, ' ');

	it('says that the refund did not go through, and who has to finish', () => {
		expect(said({}, 'admin')).toBe('Nombre modifié : 1 personne. Le remboursement de 15,00 € n’est pas passé : à refaire dans À traiter.');
		expect(said({}, 'staff')).toBe('Nombre modifié : 1 personne. Le remboursement de 15,00 € n’est pas passé : prévenez un administrateur.');
		expect(said({ missing: { amount: 1500, refused: false } }, 'admin')).toBe(
			'Nombre modifié : 1 personne. Stripe n’a pas répondu pour le remboursement de 15,00 € : à vérifier dans À traiter.'
		);
	});

	it('names what was given back, and what is to be given back on site', () => {
		expect(said({ refunded: 1000, onSite: { ...nothingOnSite, alreadyPaid: 5000, toGiveBack: 5000 } }, 'admin')).toBe(
			'Nombre modifié : 1 personne. Déjà réglé : 50,00 € · À rendre sur place : 50,00 €. 10,00 € remboursés. Le remboursement de 15,00 € n’est pas passé : à refaire dans À traiter.'
		);
	});
});

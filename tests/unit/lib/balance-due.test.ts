import { describe, it, expect } from 'vitest';
import {
	reservationAmounts,
	balanceToCollect,
	describeBalanceRevisionFr,
	reviseBalance,
	totalBalanceToCollect,
	filterReservations,
	seatingFilterOptions,
} from '../../../src/lib/utils/balance-due';

describe('reservationAmounts', () => {
	it('returns the stored total, Deposit and Balance', () => {
		expect(
			reservationAmounts({ status: 'confirmed', totalAmount: 13000, depositAmount: 4000, balanceAmount: 9000 })
		).toEqual({ total: 13000, deposit: 4000, balance: 9000 });
	});

	it('shows a zero Balance (and zero everything) for Comp Reservations', () => {
		expect(
			reservationAmounts({ status: 'confirmed', isComp: true, totalAmount: 0, depositAmount: 0, balanceAmount: 0 })
		).toEqual({ total: 0, deposit: 0, balance: 0 });
	});

	it('treats rows without a stored split (mock data) as paid in full online', () => {
		expect(reservationAmounts({ status: 'confirmed', totalAmount: 9000 })).toEqual({
			total: 9000,
			deposit: 9000,
			balance: 0,
		});
	});
});

const unpaid = { balanceSettledAmount: 0, giftCardPaidAtDoor: 0 };
/** Intl separates the amount from its symbol with a no-break space. */
const plain = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('balanceToCollect', () => {
	const due = { ...unpaid, status: 'confirmed', balanceAmount: 13000 };

	it('is the whole Balance while nothing is paid', () => {
		expect(balanceToCollect(due)).toBe(13000);
		expect(balanceToCollect({ ...due, status: 'pending' })).toBe(13000);
		expect(balanceToCollect({ ...due, status: 'processing' })).toBe(13000);
	});

	it('leaves out what a gift card paid at the door', () => {
		expect(balanceToCollect({ ...due, giftCardPaidAtDoor: 3500 })).toBe(9500);
	});

	it('is zero once settled, whatever the means', () => {
		expect(balanceToCollect({ ...due, balanceSettledAmount: 13000 })).toBe(0);
		expect(balanceToCollect({ ...due, balanceSettledAmount: 9500, giftCardPaidAtDoor: 3500 })).toBe(0);
	});

	it('is the difference for a party that grew after paying', () => {
		expect(balanceToCollect({ ...due, balanceAmount: 34000, balanceSettledAmount: 25500 })).toBe(8500);
	});

	it('never goes below zero for a party that shrank after paying', () => {
		expect(balanceToCollect({ ...due, balanceAmount: 17000, balanceSettledAmount: 34000 })).toBe(0);
	});

	it('is null (nothing to collect) for cancelled or expired bookings', () => {
		expect(balanceToCollect({ ...due, status: 'cancelled' })).toBeNull();
		expect(balanceToCollect({ ...due, status: 'expired' })).toBeNull();
	});

	it('is zero for a Comp, and for a row without a stored split', () => {
		expect(balanceToCollect({ ...due, isComp: true })).toBe(0);
		expect(balanceToCollect({ ...unpaid, status: 'confirmed' })).toBe(0);
	});
});

describe('reviseBalance', () => {
	it('asks for the whole new Balance when nothing was paid', () => {
		const revision = reviseBalance(unpaid, 34000);
		expect(revision).toEqual({ alreadyPaid: 0, toCollect: 34000, giftCardCredit: 0, toGiveBack: 0, balanceSettledAmount: 0 });
		expect(plain(describeBalanceRevisionFr(revision, 'EUR'))).toBe('Reste à régler sur place : 340,00 €');
	});

	it('asks for the difference only', () => {
		const revision = reviseBalance({ ...unpaid, balanceSettledAmount: 25500 }, 34000);
		expect(revision).toEqual({ alreadyPaid: 25500, toCollect: 8500, giftCardCredit: 0, toGiveBack: 0, balanceSettledAmount: 25500 });
		expect(plain(describeBalanceRevisionFr(revision, 'EUR'))).toBe('Déjà réglé : 255,00 € · À encaisser en plus : 85,00 €');
	});

	it('gives back what the terminal took in excess, and forgets it', () => {
		const revision = reviseBalance({ ...unpaid, balanceSettledAmount: 34000 }, 17000);
		expect(revision).toEqual({ alreadyPaid: 34000, toCollect: 0, giftCardCredit: 0, toGiveBack: 17000, balanceSettledAmount: 17000 });
		expect(plain(describeBalanceRevisionFr(revision, 'EUR'))).toBe('Déjà réglé : 340,00 € · À rendre sur place : 170,00 €');
	});

	it('gives back on the gift card first, the rest on the terminal', () => {
		const revision = reviseBalance({ balanceSettledAmount: 24000, giftCardPaidAtDoor: 10000 }, 17000);
		expect(revision).toEqual({ alreadyPaid: 34000, toCollect: 0, giftCardCredit: 10000, toGiveBack: 7000, balanceSettledAmount: 17000 });
		expect(plain(describeBalanceRevisionFr(revision, 'EUR'))).toBe(
			'Déjà réglé : 340,00 € · 100,00 € recrédités sur la carte cadeau · À rendre sur place : 70,00 €'
		);
	});

	it('says when what was paid is exactly the new Balance', () => {
		const revision = reviseBalance({ ...unpaid, balanceSettledAmount: 25500 }, 25500);
		expect(revision).toMatchObject({ toCollect: 0, giftCardCredit: 0, toGiveBack: 0, balanceSettledAmount: 25500 });
		expect(plain(describeBalanceRevisionFr(revision, 'EUR'))).toBe('Déjà réglé : 255,00 € · Rien à régler sur place');
	});
});

describe('totalBalanceToCollect', () => {
	it('sums what is still due on confirmed Reservations only', () => {
		const due = { ...unpaid, status: 'confirmed', balanceAmount: 4500 };
		expect(
			totalBalanceToCollect([
				{ ...due, balanceAmount: 9000 },
				due,
				{ ...due, balanceSettledAmount: 4500 },
				{ ...due, giftCardPaidAtDoor: 500 },
				{ ...due, isComp: true, balanceAmount: 0 },
				{ ...due, status: 'pending' },
				{ ...due, status: 'cancelled' },
				{ ...due, status: 'expired' },
			])
		).toBe(17500);
	});
});

const row = (over: Partial<Parameters<typeof filterReservations>[0][number]> = {}) => ({
	status: 'confirmed',
	seatingId: 's-lunch',
	sessionTitle: 'Lunch — Wednesday 10 June 2099, 12:00',
	sessionStartTime: '2099-06-10T12:00:00.000Z',
	guestName: 'Alice Example',
	guestEmail: 'alice@example.com',
	eventTitle: 'Summer Table',
	...over,
});

describe('filterReservations', () => {
	const rows = [
		row({ guestName: 'Alice' }),
		row({ guestName: 'Bob', seatingId: 's-dinner', sessionTitle: 'Dinner', status: 'cancelled' }),
		row({ guestName: 'Cleo', seatingId: 's-dinner', sessionTitle: 'Dinner' }),
	];

	it('keeps every row with no filter', () => {
		expect(filterReservations(rows, {})).toHaveLength(3);
		expect(filterReservations(rows, { status: 'all', seatingId: 'all', search: '  ' })).toHaveLength(3);
	});

	it('filters by Seating', () => {
		expect(filterReservations(rows, { seatingId: 's-dinner' }).map((r) => r.guestName)).toEqual(['Bob', 'Cleo']);
	});

	it('combines Seating, status and search', () => {
		expect(
			filterReservations(rows, { seatingId: 's-dinner', status: 'confirmed' }).map((r) => r.guestName)
		).toEqual(['Cleo']);
		expect(filterReservations(rows, { seatingId: 's-lunch', search: 'cleo' })).toHaveLength(0);
		expect(filterReservations(rows, { search: 'DINNER' }).map((r) => r.guestName)).toEqual(['Bob', 'Cleo']);
	});
});

describe('seatingFilterOptions', () => {
	it('lists each Seating once, chronologically', () => {
		const rows = [
			row({ seatingId: 's-dinner', sessionTitle: 'Dinner', sessionStartTime: '2099-06-10T19:00:00.000Z' }),
			row({ seatingId: 's-lunch', sessionTitle: 'Lunch', sessionStartTime: '2099-06-10T12:00:00.000Z' }),
			row({ seatingId: 's-dinner', sessionTitle: 'Dinner', sessionStartTime: '2099-06-10T19:00:00.000Z' }),
		];
		expect(seatingFilterOptions(rows)).toEqual([
			{ id: 's-lunch', label: 'Lunch' },
			{ id: 's-dinner', label: 'Dinner' },
		]);
	});

	it('prefixes the Event title when the list spans several Events', () => {
		expect(seatingFilterOptions([row({ sessionTitle: 'Lunch' })], { withEvent: true })).toEqual([
			{ id: 's-lunch', label: 'Summer Table — Lunch' },
		]);
	});
});

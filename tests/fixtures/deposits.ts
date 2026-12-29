/**
 * The same Deposit, paid three ways: tests put Reservations side by side, and
 * expect the same money whatever paid it.
 */
import { eq } from 'drizzle-orm';
import { giftCardLedger, giftCards, payments, reservations } from '../../src/lib/server/db/schema';
import { generateGiftCardCode, normaliseGiftCardCode } from '../../src/lib/utils/gift-card';
import type { getTestDatabase } from './database';

export const MEANS = ['bank card', 'gift card', 'both'] as const;
export type Means = (typeof MEANS)[number];

/** Of a Deposit paid by both, the gift card's half. */
export const giftCardShareOf = (means: Means, deposit: number) =>
	means === 'bank card' ? 0 : means === 'gift card' ? deposit : deposit / 2;

/** Turn a Reservation whose Deposit a bank card paid into one paid by `means`. */
export async function payDepositBy(db: ReturnType<typeof getTestDatabase>, reservationId: string, means: Means) {
	const [payment] = await db.select().from(payments).where(eq(payments.reservationId, reservationId));
	const share = giftCardShareOf(means, payment.amount);
	// Worth more than it paid: only what it paid may come back.
	const initialAmount = 20000;
	const [card] = await db
		.insert(giftCards)
		.values({
			code: normaliseGiftCardCode(generateGiftCardCode()),
			initialAmount,
			balance: initialAmount - share - 5000,
			expiresAt: new Date('2199-01-01'),
		})
		.returning();
	if (share > 0) {
		await db.insert(giftCardLedger).values({ giftCardId: card.id, amount: -share, reason: 'booking', reservationId });
		await db
			.update(reservations)
			.set({ giftCardAmount: share, ...(share === payment.amount ? { paymentId: null } : {}) })
			.where(eq(reservations.id, reservationId));
		if (share === payment.amount) await db.delete(payments).where(eq(payments.id, payment.id));
		else await db.update(payments).set({ amount: payment.amount - share }).where(eq(payments.id, payment.id));
	}
	return {
		/** What came back on the gift card, in all. */
		credited: async () => {
			const [now] = await db.select().from(giftCards).where(eq(giftCards.id, card.id));
			return now.balance - card.balance;
		},
		/** What Stripe gave back, in all. */
		refunded: async () => {
			const [now] = await db.select().from(payments).where(eq(payments.reservationId, reservationId));
			return now?.refundedAmount ?? 0;
		},
		cancelCard: () => db.update(giftCards).set({ status: 'cancelled' }).where(eq(giftCards.id, card.id)),
		expireCard: () => db.update(giftCards).set({ expiresAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(giftCards.id, card.id)),
	};
}

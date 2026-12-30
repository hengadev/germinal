import { db } from '../db';
import { logger } from '#lib/server/logger.ts';
import { coupons, promotionCodes, eventSessions, events } from '../db/schema';
import { eq, and, sql, desc } from 'drizzle-orm';
import { isStripeEnabled } from '../env';
import { discountAmount } from '#lib/utils/pricing.ts';
import { promoStanding } from '#lib/utils/promo-code.ts';
import { recordAuditLogIn } from './audit-log';

export type PromoCodeForAdmin = {
	id: string;
	code: string;
	active: boolean;
	maxRedemptions: number | null;
	redemptionCount: number;
	expiresAt: string | null;
	stripePromotionCodeId: string | null;
	coupon: {
		id: string;
		name: string;
		discountType: 'percent' | 'amount';
		discountValue: number;
		currency: string | null;
		maxRedemptions: number | null;
		redemptionCount: number;
		expiresAt: string | null;
		stripeCouponId: string | null;
	};
};

/** Why a promo code cannot be used for a session, in words the page can translate. */
export type PromoCodeRefusalReason =
	| 'invalid'
	| 'other_event'
	| 'inactive'
	| 'expired'
	| 'used_up'
	| 'not_found';

export type ValidatePromoCodeResult =
	| {
			valid: true;
			promotionCodeId: string;
			discountType: 'percent' | 'amount';
			discountValue: number;
			currency: string | null;
	  }
	| { valid: false; error: string; reason: PromoCodeRefusalReason };

/** Why an Admin's request about a code was not done, in the words the page shows. */
export class PromoCodeRefused extends Error {
	/** The field of the form it is about. */
	readonly field?: string;
	/** This code cannot serve again: the page offers to make another one. */
	readonly another: boolean;

	constructor(message: string, { field, another = false }: { field?: string; another?: boolean } = {}) {
		super(message);
		this.name = 'PromoCodeRefused';
		this.field = field;
		this.another = another;
	}
}

const UNKNOWN_CODE = 'Code promo introuvable. Rechargez la page.';

/**
 * Calculate discount amount in cents for a given total — the Pricing
 * module's discount maths (rounded to the cent, never more than the total).
 */
export function calculateDiscountAmount(
	discountType: 'percent' | 'amount',
	discountValue: number,
	totalAmount: number
): number {
	return discountAmount({ discountType, discountValue }, totalAmount);
}

/** What the Journal keeps of what an Admin does to a code. */
const promoLine = (actorId: string, promotionCodeId: string) => ({
	adminId: actorId,
	entityType: 'promo_code',
	entityId: promotionCodeId,
});

/**
 * Create a coupon + promotion code for an event (and mirror to Stripe if enabled).
 * A fixed-amount coupon is in the Event's currency (issue 042); a
 * percentage one has none.
 */
export async function createPromoCode(input: {
	eventId: string;
	name: string;
	code: string;
	discountType: 'percent' | 'amount';
	discountValue: number;
	maxRedemptions?: number;
	expiresAt?: Date;
}, { actorId }: { actorId?: string } = {}) {
	const normalizedCode = input.code.toUpperCase().trim();

	const [event] = await db
		.select({ currency: events.currency })
		.from(events)
		.where(eq(events.id, input.eventId))
		.limit(1);
	if (!event) {
		throw new Error('Event not found');
	}
	const currency: string | null = input.discountType === 'amount' ? event.currency : null;

	// Check code uniqueness
	const existing = await db.query.promotionCodes.findFirst({
		where: eq(promotionCodes.code, normalizedCode),
	});
	if (existing) {
		throw new PromoCodeRefused(`Le code ${normalizedCode} existe déjà.`, { field: 'code' });
	}

	let stripeCouponId: string | null = null;
	let stripePromoCodeId: string | null = null;

	// Sync to Stripe if enabled
	if (isStripeEnabled()) {
		try {
			const { createStripeCoupon, createStripePromotionCode } = await import('./stripe');
			const stripeCoupon = await createStripeCoupon({
				name: input.name,
				discountType: input.discountType,
				discountValue: input.discountValue,
				currency: currency ?? undefined,
				maxRedemptions: input.maxRedemptions,
				expiresAt: input.expiresAt,
			});
			stripeCouponId = stripeCoupon.id;

			const stripePromoCode = await createStripePromotionCode({
				stripeCouponId: stripeCoupon.id,
				code: normalizedCode,
				maxRedemptions: input.maxRedemptions,
				expiresAt: input.expiresAt,
			});
			stripePromoCodeId = stripePromoCode.id;
		} catch (err) {
			logger.error({ err }, '[PromoCodes] Failed to create Stripe coupon/promo code — continuing with local-only');
		}
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	return await db.transaction(async (tx: any) => {
		const [coupon] = await tx.insert(coupons).values({
			eventId: input.eventId,
			name: input.name,
			discountType: input.discountType,
			discountValue: input.discountValue,
			currency,
			maxRedemptions: input.maxRedemptions ?? null,
			expiresAt: input.expiresAt ?? null,
			active: true,
			stripeCouponId,
		}).returning();

		const [promoCode] = await tx.insert(promotionCodes).values({
			couponId: coupon.id,
			code: normalizedCode,
			maxRedemptions: input.maxRedemptions ?? null,
			expiresAt: input.expiresAt ?? null,
			active: true,
			stripePromotionCodeId: stripePromoCodeId,
		}).returning();

		if (actorId) {
			await recordAuditLogIn(tx, {
				...promoLine(actorId, promoCode.id),
				action: 'promo_code.create',
				// Never the coupon's name: it is typed freely.
				metadata: {
					code: normalizedCode,
					eventId: input.eventId,
					discountType: input.discountType,
					discountValue: input.discountValue,
					currency,
				},
			});
		}

		return { coupon, promoCode };
	});
}

/**
 * Validate a promotion code for a given event session.
 * Returns discount info if valid, or an error message.
 */
export async function validatePromoCode(
	code: string,
	sessionId: string
): Promise<ValidatePromoCodeResult> {
	const normalizedCode = code.toUpperCase().trim();

	// Look up the session to get the event
	const session = await db.query.eventSessions.findFirst({
		where: eq(eventSessions.id, sessionId),
		columns: { eventId: true },
	});

	if (!session) {
		return { valid: false, error: 'Session not found', reason: 'not_found' };
	}

	// Look up promo code with its coupon
	const promoCode = await db.query.promotionCodes.findFirst({
		where: eq(promotionCodes.code, normalizedCode),
		with: { coupon: true },
	});

	if (!promoCode) {
		return { valid: false, error: 'Invalid promotion code', reason: 'invalid' };
	}

	// Check promo code belongs to this event (via coupon)
	if (promoCode.coupon.eventId !== session.eventId) {
		return { valid: false, error: 'Promotion code is not valid for this event', reason: 'other_event' };
	}

	// Check active status
	if (!promoCode.active || !promoCode.coupon.active) {
		return { valid: false, error: 'Promotion code is no longer active', reason: 'inactive' };
	}

	const now = new Date();

	// Check expiry
	if (promoCode.expiresAt && promoCode.expiresAt < now) {
		return { valid: false, error: 'Promotion code has expired', reason: 'expired' };
	}
	if (promoCode.coupon.expiresAt && promoCode.coupon.expiresAt < now) {
		return { valid: false, error: 'Promotion code has expired', reason: 'expired' };
	}

	// Check redemption limits
	if (
		promoCode.maxRedemptions !== null &&
		promoCode.redemptionCount >= promoCode.maxRedemptions
	) {
		return { valid: false, error: 'Promotion code has reached its usage limit', reason: 'used_up' };
	}
	if (
		promoCode.coupon.maxRedemptions !== null &&
		promoCode.coupon.redemptionCount >= promoCode.coupon.maxRedemptions
	) {
		return { valid: false, error: 'Promotion code has reached its usage limit', reason: 'used_up' };
	}

	return {
		valid: true,
		promotionCodeId: promoCode.id,
		discountType: promoCode.coupon.discountType,
		discountValue: promoCode.coupon.discountValue,
		currency: promoCode.coupon.currency,
	};
}

/**
 * Atomically increment redemption count for a promotion code and its coupon.
 * Must be called inside an existing transaction.
 * Throws if the code has been exhausted since last validation (race condition guard).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function incrementRedemption(promotionCodeId: string, tx: any): Promise<void> {
	const now = new Date();

	// Atomic check + increment on promo code
	const [updatedCode] = await tx
		.update(promotionCodes)
		.set({
			redemptionCount: sql`${promotionCodes.redemptionCount} + 1`,
			updatedAt: now,
		})
		.where(
			and(
				eq(promotionCodes.id, promotionCodeId),
				eq(promotionCodes.active, true),
				sql`(${promotionCodes.maxRedemptions} IS NULL OR ${promotionCodes.redemptionCount} < ${promotionCodes.maxRedemptions})`
			)
		)
		.returning({ couponId: promotionCodes.couponId });

	if (!updatedCode) {
		throw new Error('Promotion code is no longer available');
	}

	// Atomic check + increment on coupon
	const [updatedCoupon] = await tx
		.update(coupons)
		.set({
			redemptionCount: sql`${coupons.redemptionCount} + 1`,
			updatedAt: now,
		})
		.where(
			and(
				eq(coupons.id, updatedCode.couponId),
				eq(coupons.active, true),
				sql`(${coupons.maxRedemptions} IS NULL OR ${coupons.redemptionCount} < ${coupons.maxRedemptions})`
			)
		)
		.returning({ id: coupons.id });

	if (!updatedCoupon) {
		throw new Error('Promotion code is no longer available');
	}
}

/**
 * Decrement redemption count (on reservation expiry or cancellation).
 */
export async function decrementRedemption(promotionCodeId: string): Promise<void> {
	const promoCode = await db.query.promotionCodes.findFirst({
		where: eq(promotionCodes.id, promotionCodeId),
		columns: { couponId: true },
	});
	if (!promoCode) return;

	const now = new Date();
	await db.update(promotionCodes)
		.set({
			redemptionCount: sql`GREATEST(0, ${promotionCodes.redemptionCount} - 1)`,
			updatedAt: now,
		})
		.where(eq(promotionCodes.id, promotionCodeId));

	await db.update(coupons)
		.set({
			redemptionCount: sql`GREATEST(0, ${coupons.redemptionCount} - 1)`,
			updatedAt: now,
		})
		.where(eq(coupons.id, promoCode.couponId));
}

/**
 * Deactivate a promotion code (and notify Stripe if enabled).
 */
export async function deactivatePromoCode(
	promotionCodeId: string,
	{ actorId }: { actorId?: string } = {}
): Promise<void> {
	const promoCode = await db.query.promotionCodes.findFirst({
		where: eq(promotionCodes.id, promotionCodeId),
		columns: { code: true, stripePromotionCodeId: true, couponId: true },
		with: { coupon: { columns: { eventId: true } } },
	});
	if (!promoCode) throw new PromoCodeRefused(UNKNOWN_CODE);

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	await db.transaction(async (tx: any) => {
		// Only a code that was still on: asking twice writes one line.
		const [switched] = await tx.update(promotionCodes)
			.set({ active: false, updatedAt: new Date() })
			.where(and(eq(promotionCodes.id, promotionCodeId), eq(promotionCodes.active, true)))
			.returning({ id: promotionCodes.id });
		if (switched && actorId) {
			await recordAuditLogIn(tx, {
				...promoLine(actorId, promotionCodeId),
				action: 'promo_code.deactivate',
				metadata: { code: promoCode.code, eventId: promoCode.coupon.eventId },
			});
		}
	});

	// Deactivate in Stripe if synced
	if (promoCode.stripePromotionCodeId && isStripeEnabled()) {
		try {
			const { deactivateStripePromotionCode } = await import('./stripe');
			await deactivateStripePromotionCode(promoCode.stripePromotionCodeId);
		} catch (err) {
			logger.error({ err }, '[PromoCodes] Failed to deactivate Stripe promotion code');
		}
	}
}

/**
 * Switch a code on again. Stripe first: a code is never said to be back when Stripe still
 * refuses it at the payment. A code that Stripe never had is only a line here.
 * Gives the code as it is written.
 */
export async function reactivatePromoCode(
	promotionCodeId: string,
	{ actorId }: { actorId?: string } = {}
): Promise<string> {
	const promoCode = await db.query.promotionCodes.findFirst({
		where: eq(promotionCodes.id, promotionCodeId),
		with: { coupon: true },
	});
	if (!promoCode) throw new PromoCodeRefused(UNKNOWN_CODE);

	const { code } = promoCode;
	const standing = promoStanding(promoCode);
	if (standing === 'expired') {
		throw new PromoCodeRefused(`Le code ${code} a expiré : il ne peut pas être réactivé. Créez un autre code.`, { another: true });
	}
	if (standing === 'used-up') {
		throw new PromoCodeRefused(`Le code ${code} est épuisé : il ne peut pas être réactivé. Créez un autre code.`, { another: true });
	}
	if (standing === 'active') return code;

	if (promoCode.stripePromotionCodeId && isStripeEnabled()) {
		try {
			const { reactivateStripePromotionCode } = await import('./stripe');
			await reactivateStripePromotionCode(promoCode.stripePromotionCodeId);
		} catch (err) {
			logger.error({ err }, '[PromoCodes] Failed to reactivate Stripe promotion code');
			// An answer of « no » is final (its coupon is over); anything else may pass.
			if ((err as { type?: string })?.type === 'StripeInvalidRequestError') {
				throw new PromoCodeRefused(`Stripe refuse de réactiver le code ${code} : il reste désactivé. Créez un autre code.`, { another: true });
			}
			throw new PromoCodeRefused(`Stripe ne répond pas : le code ${code} reste désactivé. Réessayez.`);
		}
	}

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	await db.transaction(async (tx: any) => {
		// Only a code that was still off: asking twice writes one line.
		const [switched] = await tx.update(promotionCodes)
			.set({ active: true, updatedAt: new Date() })
			.where(and(eq(promotionCodes.id, promotionCodeId), eq(promotionCodes.active, false)))
			.returning({ id: promotionCodes.id });
		if (switched && actorId) {
			await recordAuditLogIn(tx, {
				...promoLine(actorId, promotionCodeId),
				action: 'promo_code.reactivate',
				metadata: { code, eventId: promoCode.coupon.eventId },
			});
		}
	});

	return code;
}

/**
 * Get all promotion codes for an event (with coupon details), for admin display.
 */
export async function getPromoCodesForEvent(eventId: string): Promise<PromoCodeForAdmin[]> {
	const results = await db.query.coupons.findMany({
		where: eq(coupons.eventId, eventId),
		with: {
			promotionCodes: true,
		},
		orderBy: [desc(coupons.createdAt)],
	});

	return results.flatMap((coupon: typeof results[number]) =>
		coupon.promotionCodes.map((pc: typeof coupon.promotionCodes[number]) => ({
			id: pc.id,
			code: pc.code,
			active: pc.active,
			maxRedemptions: pc.maxRedemptions,
			redemptionCount: pc.redemptionCount,
			expiresAt: pc.expiresAt?.toISOString() ?? null,
			stripePromotionCodeId: pc.stripePromotionCodeId,
			coupon: {
				id: coupon.id,
				name: coupon.name,
				discountType: coupon.discountType,
				discountValue: coupon.discountValue,
				currency: coupon.currency,
				maxRedemptions: coupon.maxRedemptions,
				redemptionCount: coupon.redemptionCount,
				expiresAt: coupon.expiresAt?.toISOString() ?? null,
				stripeCouponId: coupon.stripeCouponId,
			},
		}))
	);
}

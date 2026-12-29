import Stripe from 'stripe';
import { env, isStripeEnabled } from '../env';
import { GIFT_CARD_MESSAGE_MAX } from '#lib/server/validators/gift-card.ts';
import { joinName } from '#lib/utils/person-name.ts';

let stripeClient: Stripe | null = null;

export function getStripeClient(): Stripe {
	if (!isStripeEnabled()) {
		throw new Error('Stripe is not configured. Set STRIPE_SECRET_KEY in environment variables.');
	}

	if (!stripeClient) {
		stripeClient = new Stripe(env.STRIPE_SECRET_KEY, {
			apiVersion: '2025-12-15.clover',
			typescript: true,
		});
	}

	return stripeClient;
}

export type CreateCheckoutSessionParams = {
	reservationId: string;
	accessToken: string;
	amount: number;
	currency: string;
	quantity: number;
	productName: string;
	customerEmail: string;
	metadata: {
		reservationId: string;
		sessionId: string;
		guestEmail: string;
	};
	successUrl: string;
	cancelUrl: string;
	expiresAt: Date;
};

/**
 * Create a Stripe Checkout Session for a reservation (hosted Stripe payment page)
 */
export async function createCheckoutSession(params: CreateCheckoutSessionParams) {
	const stripe = getStripeClient();

	// Stripe minimum expiry is 30 minutes; use whichever is later
	const expiresAt = Math.max(
		Math.floor(params.expiresAt.getTime() / 1000),
		Math.floor(Date.now() / 1000) + 30 * 60
	);

	const session = await stripe.checkout.sessions.create({
		mode: 'payment',
		customer_email: params.customerEmail,
		line_items: [{
			price_data: {
				currency: params.currency.toLowerCase(),
				unit_amount: params.amount,
				product_data: {
					name: params.productName,
				},
			},
			quantity: 1,
		}],
		payment_intent_data: {
			metadata: params.metadata,
		},
		metadata: params.metadata,
		success_url: params.successUrl,
		cancel_url: params.cancelUrl,
		expires_at: expiresAt,
	}, {
		idempotencyKey: `checkout-${params.reservationId}`,
	});

	return session;
}

export type CreateGiftCardCheckoutParams = {
	amount: number;
	buyerFirstName: string;
	buyerLastName: string;
	buyerEmail: string;
	recipientFirstName: string;
	recipientLastName: string;
	recipientEmail: string | null;
	message: string | null;
	delivery: 'buyer' | 'recipient';
	locale: 'fr' | 'en';
	successUrl: string;
	cancelUrl: string;
};

/**
 * Create a Stripe Checkout Session for a gift card purchase (issue 064).
 * The form's details travel in the session metadata (all strings — Stripe
 * rejects other types and caps each value at 500 characters, hence the
 * capped message). The webhook routes on metadata.kind === 'gift_card'.
 */
export async function createGiftCardCheckoutSession(
	params: CreateGiftCardCheckoutParams
) {
	const stripe = getStripeClient();

	const metadata: Record<string, string> = {
		kind: 'gift_card',
		amount: String(params.amount),
		buyerFirstName: params.buyerFirstName,
		buyerLastName: params.buyerLastName,
		// The full names too, for the previous app version's webhook while a
		// deploy rolls out (drop with the old columns).
		buyerName: joinName(params.buyerFirstName, params.buyerLastName),
		buyerEmail: params.buyerEmail,
		recipientFirstName: params.recipientFirstName,
		recipientLastName: params.recipientLastName,
		recipientName: joinName(params.recipientFirstName, params.recipientLastName),
		recipientEmail: params.recipientEmail ?? '',
		message: (params.message ?? '').slice(0, GIFT_CARD_MESSAGE_MAX),
		delivery: params.delivery,
		locale: params.locale,
	};

	return stripe.checkout.sessions.create(
		{
			mode: 'payment',
			customer_email: params.buyerEmail,
			line_items: [
				{
					price_data: {
						currency: 'eur',
						unit_amount: params.amount,
						product_data: {
							name: 'Carte cadeau Germinal / Gift card',
						},
					},
					quantity: 1,
					},
			],
			payment_intent_data: { metadata },
			metadata,
			success_url: params.successUrl,
			cancel_url: params.cancelUrl,
			expires_at: Math.floor(Date.now() / 1000) + 24 * 60 * 60,
		},
		{
			// One session per form submission; a retry gets a new session.
			idempotencyKey: `gift-card-${crypto.randomUUID()}`,
		}
	);
}

/**
 * Cancel a Stripe Checkout Session (for failed reservations)
 */
export async function cancelCheckoutSession(sessionId: string): Promise<void> {
	const stripe = getStripeClient();
	try {
		await stripe.checkout.sessions.expire(sessionId);
	} catch (error) {
		if (error instanceof Stripe.errors.StripeError) {
			if (error.code === 'resource_missing') return; // Already expired/completed
		}
		throw error;
	}
}

/**
 * Close the Stripe side of an expired Reservation's payment, so it can no
 * longer be paid. Until the payment webhook swaps in the PaymentIntent id,
 * the payment holds the Checkout Session id (`cs_…`): that session is
 * expired. A PaymentIntent id (`pi_…`) is cancelled. An object that is
 * already in a terminal state (session complete or expired, intent
 * succeeded or canceled) counts as closed. Any other failure throws, so the
 * expiry job retries on its next run.
 */
export async function closeStripePayment(stripeId: string): Promise<void> {
	const stripe = getStripeClient();

	if (stripeId.startsWith('cs_')) {
		try {
			await stripe.checkout.sessions.expire(stripeId);
		} catch (error) {
			if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;
			// Stripe refuses to expire a session that is no longer open.
			const session = await stripe.checkout.sessions.retrieve(stripeId);
			if (session.status === 'open') throw error;
		}
		return;
	}

	try {
		await stripe.paymentIntents.cancel(stripeId);
	} catch (error) {
		if (!(error instanceof Stripe.errors.StripeInvalidRequestError)) throw error;
		// Stripe refuses to cancel an intent that already succeeded or was canceled.
		const intent = await stripe.paymentIntents.retrieve(stripeId);
		if (intent.status !== 'succeeded' && intent.status !== 'canceled') throw error;
	}
}

/**
 * Create a refund for a PaymentIntent. Pass `amount` (in cents) for a
 * partial refund; pass an `idempotencyKey` when the refund may be retried
 * or raced by concurrent callers — Stripe then answers every call with the
 * same refund instead of issuing several.
 */
export async function createRefund(
	paymentIntentId: string,
	amount?: number,
	options: { idempotencyKey?: string } = {}
) {
	const stripe = getStripeClient();

	const refund = await stripe.refunds.create(
		{
			payment_intent: paymentIntentId,
			amount, // Optional: partial refund
		},
		options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : undefined
	);

	return refund;
}

/**
 * What Stripe has given back of a PaymentIntent, in minor units, without the
 * refunds that it gave up.
 */
export async function refundedByStripe(paymentIntentId: string): Promise<number> {
	const refunds = await getStripeClient().refunds.list({ payment_intent: paymentIntentId, limit: 100 });
	return refunds.data.reduce(
		(sum, refund) => (refund.status === 'failed' || refund.status === 'canceled' ? sum : sum + refund.amount),
		0
	);
}

/**
 * Create a Stripe Coupon object
 */
export async function createStripeCoupon(params: {
	name: string;
	discountType: 'percent' | 'amount';
	discountValue: number;
	currency?: string;
	maxRedemptions?: number;
	expiresAt?: Date;
}) {
	const stripe = getStripeClient();

	return await stripe.coupons.create({
		name: params.name,
		...(params.discountType === 'percent'
			? { percent_off: params.discountValue }
			: { amount_off: params.discountValue, currency: (params.currency ?? 'eur').toLowerCase() }),
		max_redemptions: params.maxRedemptions ?? undefined,
		redeem_by: params.expiresAt ? Math.floor(params.expiresAt.getTime() / 1000) : undefined,
	});
}

/**
 * Create a Stripe PromotionCode attached to a coupon
 */
export async function createStripePromotionCode(params: {
	stripeCouponId: string;
	code: string;
	maxRedemptions?: number;
	expiresAt?: Date;
}) {
	const stripe = getStripeClient();

	return await stripe.promotionCodes.create({
		promotion: { type: 'coupon', coupon: params.stripeCouponId },
		code: params.code,
		max_redemptions: params.maxRedemptions ?? undefined,
		expires_at: params.expiresAt ? Math.floor(params.expiresAt.getTime() / 1000) : undefined,
	});
}

/**
 * Deactivate a Stripe PromotionCode
 */
export async function deactivateStripePromotionCode(stripePromotionCodeId: string): Promise<void> {
	const stripe = getStripeClient();
	await stripe.promotionCodes.update(stripePromotionCodeId, { active: false });
}

/** Switch a promotion code on again. Stripe refuses when its coupon is over. */
export async function reactivateStripePromotionCode(stripePromotionCodeId: string): Promise<void> {
	const stripe = getStripeClient();
	await stripe.promotionCodes.update(stripePromotionCodeId, { active: true });
}

/**
 * Verify webhook signature
 */
export function verifyWebhookSignature(
	payload: string,
	signature: string,
	secret: string
): Stripe.Event {
	const stripe = getStripeClient();

	try {
		return stripe.webhooks.constructEvent(payload, signature, secret);
	} catch (error) {
		throw new Error(`Webhook signature verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
	}
}

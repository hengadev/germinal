import { error } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { verifyWebhookSignature } from '#lib/server/services/stripe.ts';
import { handlePaymentSuccess, handlePaymentFailure, handleRefund, handleRefundFailed, handleCheckoutSuccess, handleAsyncPaymentFailed } from '#lib/server/services/payments.ts';
import { handleDisputeCreated, handleDisputeUpdated, handleDisputeClosed } from '#lib/server/services/disputes.ts';
import { logger } from '#lib/server/logger.ts';
import type { RequestHandler } from './$types';
import type Stripe from 'stripe';

export const POST: RequestHandler = async ({ request }) => {
	// Get raw body (needed for signature verification)
	const payload = await request.text();
	const signature = request.headers.get('stripe-signature');

	if (!signature) {
		throw error(400, 'Missing stripe-signature header');
	}

	let event: Stripe.Event;

	try {
		// Verify webhook signature
		event = verifyWebhookSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET);
	} catch (err) {
		logger.error({ error: err }, 'Webhook signature verification failed');
		throw error(400, 'Invalid webhook signature');
	}

	logger.info({ eventType: event.type }, 'Received Stripe webhook');

	try {
		// Handle different event types
		switch (event.type) {
			case 'checkout.session.completed':
				await handleCheckoutSuccess(event.data.object as Stripe.Checkout.Session);
				break;

			case 'checkout.session.async_payment_succeeded':
				// A delayed payment method succeeded: confirms like a paid completion
				await handleCheckoutSuccess(event.data.object as Stripe.Checkout.Session);
				break;

			case 'checkout.session.async_payment_failed':
				// A delayed payment method failed: handled like a payment failure
				await handleAsyncPaymentFailed(event.data.object as Stripe.Checkout.Session);
				break;

			case 'payment_intent.succeeded':
				// Handled via checkout.session.completed; this fires as a duplicate — ignore
				break;

			case 'payment_intent.payment_failed':
				await handlePaymentFailure(event.data.object as Stripe.PaymentIntent);
				break;

			case 'charge.refunded':
				await handleRefund(event.data.object as Stripe.Charge);
				break;

			case 'refund.failed':
				// Accepted, then given up: the money is owed again
				await handleRefundFailed(event.data.object as Stripe.Refund);
				break;

			case 'charge.dispute.created':
				await handleDisputeCreated(event.data.object as Stripe.Dispute);
				break;

			case 'charge.dispute.updated':
				await handleDisputeUpdated(event.data.object as Stripe.Dispute);
				break;

			case 'charge.dispute.closed':
				await handleDisputeClosed(event.data.object as Stripe.Dispute);
				break;

			default:
				logger.info({ eventType: event.type }, 'Unhandled event type');
		}

		return Response.json({ received: true });
	} catch (err) {
		const errorMsg = err instanceof Error ? err.message : 'Unknown error';
		logger.error({ error: err, eventType: event.type }, 'Webhook handler error');

		// Determine if this is a transient or permanent error
		const isTransientError = err instanceof Error && (
			errorMsg.includes('connection') ||
			errorMsg.includes('timeout') ||
			errorMsg.includes('network') ||
			errorMsg.includes('ECONNREFUSED') ||
			errorMsg.includes('ETIMEDOUT')
		);

		if (isTransientError) {
			// Transient errors should trigger retry (500 status)
			throw error(500, 'Webhook processing temporarily failed');
		} else {
			// Permanent errors should not trigger retry (200 status)
			// Stripe will not retry, preventing infinite loop
			return Response.json({ received: true, error: 'Webhook processing failed' });
		}
	}
};

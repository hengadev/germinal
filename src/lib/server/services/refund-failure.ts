/**
 * A refund that Stripe refused, did not answer, or gave up weeks later: what
 * is remembered of it on the Payment (`last_error`), so that À traiter keeps
 * the amount until it has really been given back.
 */
import { createHash } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { auditLog, payments } from '../db/schema';
import { OWED_OTHERWISE_ACTION as REFUND_FAILED_ACTION } from './deposit';

/** How `last_error` begins when it tells a refund that did not go through. */
export const REFUND_FAILED = 'Refund failed: ';

export interface RefundFailure {
	/**
	 * What `refundedAmount` reaches once everything owed is given back:
	 * whoever gives a part of it, here or in Stripe, leaves the rest owed.
	 * Null for a failure written before this was kept.
	 */
	target: number | null;
	/** Stripe's code: `charge_disputed`, `expired_or_canceled_card`… */
	code: string | null;
	/** Stripe's own sentence. */
	message: string;
	/** Stripe had accepted it, and the Guest was told, before it gave it up. */
	guestWasTold?: boolean;
	/**
	 * Stripe did not answer: the money may have left. The same amount asked
	 * for again, as long as nothing else was given back, is the same request.
	 */
	unanswered?: { key: string; amount: number; refundedAmount: number };
}

type Refunded = { amount: number; refundedAmount: number };

export function readRefundFailure(lastError: string | null): RefundFailure | null {
	if (!lastError?.startsWith(REFUND_FAILED)) return null;
	const text = lastError.slice(REFUND_FAILED.length);
	try {
		const kept = JSON.parse(text);
		if (kept && typeof kept === 'object' && typeof kept.target !== 'undefined') return kept as RefundFailure;
	} catch {
		// Written before the amount was kept: Stripe's sentence alone.
	}
	return { target: null, code: null, message: text };
}

export function writeRefundFailure(failure: RefundFailure): string {
	return REFUND_FAILED + JSON.stringify(failure);
}

/** What is still owed after a failure, in minor units. */
export function stillOwed(failure: RefundFailure, payment: Refunded): number {
	return Math.max(0, Math.min(failure.target ?? payment.amount, payment.amount) - payment.refundedAmount);
}

/** `last_error` once a refund is recorded: the failure stays as long as something is owed. */
export function lastErrorAfterRefund(lastError: string | null, payment: Refunded): string | null {
	const failure = readRefundFailure(lastError);
	return failure && stillOwed(failure, payment) > 0 ? lastError : null;
}

/** What is owed once `reached` was to be given back in all, on top of an earlier failure. */
export function targetAfter(previous: RefundFailure | null, reached: number): number | null {
	if (previous?.target === null) return null;
	return Math.max(previous?.target ?? 0, reached);
}

/** Stripe's clear answers: no money left. After any other error, nobody knows. */
const REFUSALS = ['StripeInvalidRequestError', 'StripeCardError', 'StripePermissionError', 'StripeAuthenticationError'];
export const isRefusal = (error: unknown) =>
	error instanceof RefundGivenUp || REFUSALS.includes((error as { type?: string } | null)?.type ?? '');

/** Stripe answered with a refund that it had already given up. */
export class RefundGivenUp extends Error {
	constructor(
		readonly refundId: string,
		readonly code: string
	) {
		super(code);
	}
}

/** The id of a line of the Journal that is written once, however often what it tells arrives. */
export function journalId(what: string): string {
	const hash = createHash('sha256').update(what).digest('hex');
	return [hash.slice(0, 8), hash.slice(8, 12), hash.slice(12, 16), hash.slice(16, 20), hash.slice(20, 32)].join('-');
}

/** The line of a refund that Stripe gave up: its event may come twice. */
export const givenUpJournalId = (refundId: string) => journalId(`refund-given-up-${refundId}`);

/** The key of a request that Stripe left without an answer, when this is the same one. */
export async function unansweredKey(paymentId: string, amount: number): Promise<string | null> {
	const [payment] = await db
		.select({ lastError: payments.lastError, refundedAmount: payments.refundedAmount })
		.from(payments)
		.where(eq(payments.id, paymentId));
	const asked = readRefundFailure(payment?.lastError ?? null)?.unanswered;
	return asked && asked.amount === amount && asked.refundedAmount === payment?.refundedAmount ? asked.key : null;
}

const stillUnanswered = (failure: RefundFailure | null, answeredKey: string) =>
	failure?.unanswered?.key === answeredKey ? undefined : failure?.unanswered;

/**
 * Stripe repeats its answer to a known key for a day: after a refusal, the
 * next request has to open another one. The keys carry `updatedAt`.
 */
export async function openAnotherKey(paymentId: string, refusedKey: string): Promise<void> {
	await db.transaction(async (tx: typeof db) => {
		const [now] = await tx.select({ lastError: payments.lastError }).from(payments).where(eq(payments.id, paymentId)).for('update');
		const failure = readRefundFailure(now?.lastError ?? null);
		await tx
			.update(payments)
			.set({
				updatedAt: new Date(),
				...(failure?.unanswered?.key === refusedKey
					? { lastError: writeRefundFailure({ ...failure, unanswered: undefined }) }
					: {}),
			})
			.where(eq(payments.id, paymentId));
	});
}

/**
 * Remember that `amount` did not go back, on the Payment and in the Journal.
 * False when it did after all: Stripe's report came while the app was still
 * waiting for the answer.
 */
export async function recordRefundFailure(input: {
	payment: { id: string; refundedAmount: number };
	amount: number;
	idempotencyKey: string;
	error: unknown;
	/** Who gives back; null for a Guest who cancels. */
	actorId: string | null;
}): Promise<boolean> {
	const { payment, amount, idempotencyKey, error, actorId } = input;
	const refused = isRefusal(error);
	const message = error instanceof Error ? error.message : String(error);
	return db.transaction(async (tx: typeof db) => {
		const [now] = await tx.select().from(payments).where(eq(payments.id, payment.id)).for('update');
		if (!now) return true;
		if (!refused && now.refundedAmount >= payment.refundedAmount + amount) return false;

		const previous = readRefundFailure(now.lastError);
		const failure: RefundFailure = {
			target: targetAfter(previous, now.refundedAmount + amount),
			code: (error as { code?: string } | null)?.code ?? null,
			message,
			...(previous?.guestWasTold ? { guestWasTold: true } : {}),
			// Another request may still be without an answer.
			unanswered: refused
				? stillUnanswered(previous, idempotencyKey)
				: { key: idempotencyKey, amount, refundedAmount: now.refundedAmount },
		};
		await tx
			.update(payments)
			.set({
				lastError: writeRefundFailure(failure),
				// Opens another key, as openAnotherKey does.
				...(refused ? { updatedAt: new Date() } : {}),
			})
			.where(eq(payments.id, payment.id));
		const refundId = error instanceof RefundGivenUp ? error.refundId : null;
		await tx
			.insert(auditLog)
			.values({
				...(refundId ? { id: givenUpJournalId(refundId) } : {}),
				adminId: actorId,
				action: REFUND_FAILED_ACTION,
				entityType: 'reservation',
				entityId: now.reservationId,
				metadata: {
					missing: amount,
					reason: message,
					...(refused ? {} : { unanswered: true }),
					...(refundId ? { refundId } : {}),
					...(actorId ? {} : { by: 'guest' }),
				},
			})
			.onConflictDoNothing();
		return true;
	});
}

/** Whether Stripe gave up a refund of this Reservation, once accepted. */
export async function someRefundWasGivenUp(reservationId: string): Promise<boolean> {
	const [line] = await db
		.select({ id: auditLog.id })
		.from(auditLog)
		.where(
			and(
				eq(auditLog.entityType, 'reservation'),
				eq(auditLog.entityId, reservationId),
				eq(auditLog.action, REFUND_FAILED_ACTION),
				sql`${auditLog.metadata}->>'refundId' is not null`
			)
		)
		.limit(1);
	return Boolean(line);
}

/**
 * The frequent refusals in French, by Stripe's code. Stripe's sentence tells
 * them when there is no code: a failure written before the code was kept.
 */
const REASONS_FR: { codes: string[]; says: RegExp; fr: string }[] = [
	{
		codes: ['charge_disputed', 'charge_for_pending_refund_disputed'],
		says: /charge_disputed|refund_disputed|charged back|disputed/i,
		fr: 'Paiement contesté par le client auprès de sa banque',
	},
	{
		codes: ['charge_already_refunded'],
		says: /charge_already_refunded|already been refunded/i,
		fr: 'Paiement déjà remboursé',
	},
	{
		codes: ['balance_insufficient', 'insufficient_funds'],
		says: /balance_insufficient|insufficient[ _](available )?(funds|balance)/i,
		fr: 'Plus assez d’argent sur le compte Stripe',
	},
	{
		codes: ['expired_or_canceled_card', 'lost_or_stolen_card'],
		says: /expired_or_canceled_card|lost_or_stolen_card/i,
		fr: 'Carte bancaire du client fermée',
	},
];

/** Why the money did not go back, and Stripe's sentence when this does not say it. */
export function refundFailureFr(failure: RefundFailure): { reason: string; stripeSays: string | null } {
	const known =
		REASONS_FR.find(({ codes }) => codes.includes(failure.code ?? '')) ??
		REASONS_FR.find(({ says }) => says.test(failure.message));
	if (known) return { reason: known.fr, stripeSays: null };
	if (failure.unanswered) {
		return { reason: 'Stripe n’a pas répondu : l’argent est peut-être parti, vérifiez dans Stripe', stripeSays: failure.message };
	}
	return { reason: 'Refus de Stripe, voir le détail', stripeSays: failure.message };
}

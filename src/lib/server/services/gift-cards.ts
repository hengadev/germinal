/**
 * Gift cards (issue 063): a deep service. A card's balance always equals
 * its initial amount plus its ledger (negative used, positive credited),
 * and every movement locks the card row before writing, so two
 * concurrent redemptions can never overspend (like check-ins).
 */
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { db } from '../db';
import { giftCardLedger, giftCards, reservations, users } from '../db/schema';
import { mayHaveLeft, PERHAPS_LEFT_FR } from '../may-have-left';
import { recordAuditLog, recordAuditLogIn } from './audit-log';
import { logger } from '#lib/server/logger.ts';
import { env } from '#lib/server/env.ts';
import { sendGiftCardEmail, sendGiftCardReceiptEmail } from './email';
import {
	formatGiftCardCode,
	generateGiftCardCode,
	GIFT_CARD_DATE_REFUSAL,
	giftCardCutoff,
	giftCardHolder,
	giftCardLastDayText,
	giftCardResendRefusal,
	giftCardStillPays,
	maskGiftCardCode,
	normaliseGiftCardCode,
	readGiftCardDay
} from '#lib/utils/gift-card.ts';
import type Stripe from 'stripe';
import { z } from 'zod';
import { fuzzyFilter } from '#lib/utils/fuzzy-search.ts';
import { joinName, nameColumns, nameFromInput } from '#lib/utils/person-name.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import { formatCurrency } from '#lib/utils/currency.ts';
import { dayOf } from '#lib/utils/event-time.ts';
import { PARIS } from '#lib/utils/french-dates.ts';

/** A gift card's buyer or recipient name: first and last name, and the
 * full name the previous app version still reads; all null when none. */
function personName(
	firstName: string | null | undefined,
	lastName: string | null | undefined,
	name: string | null | undefined
): { first: string | null; last: string | null; full: string | null } {
	const n = nameColumns({ firstName, lastName, name });
	if (n.fullName === '') return { first: null, last: null, full: null };
	return { first: n.firstName, last: n.lastName, full: n.fullName };
}

/** Why findUsable refused a card. */
export type GiftCardUnusableReason = 'unknown' | 'expired' | 'cancelled' | 'empty';

export type FindUsableResult =
	| { ok: true; card: GiftCard }
	| { ok: false; reason: GiftCardUnusableReason };

/** A card as returned to callers (never includes the raw code twice). */
export type GiftCard = typeof giftCards.$inferSelect;

export type LedgerReason = (typeof giftCardLedger.$inferSelect)['reason'];

export interface IssueGiftCardInput {
	/** Minor units (cents), strictly positive. */
	amount: number;
	/** Defaults to one year from now. */
	expiresAt?: Date;
	/** First and last names apart; an old caller's full name is split. */
	recipientFirstName?: string | null;
	recipientLastName?: string | null;
	/** @deprecated One name, split at its first space. */
	recipientName?: string | null;
	recipientEmail?: string | null;
	message?: string | null;
	buyerFirstName?: string | null;
	buyerLastName?: string | null;
	/** @deprecated One name, split at its first space. */
	buyerName?: string | null;
	buyerEmail?: string | null;
	origin?: 'online' | 'admin';
	stripeReference?: string | null;
}

/** Issue a card: balance starts at the initial amount, ledger empty. */
export async function issueGiftCard(
	input: IssueGiftCardInput,
	client: typeof db = db
): Promise<GiftCard> {
	const expiresAt =
		input.expiresAt ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
	const recipient = personName(input.recipientFirstName, input.recipientLastName, input.recipientName);
	const buyer = personName(input.buyerFirstName, input.buyerLastName, input.buyerName);

	// Codes are random and unique; a collision retries with a fresh one.
	for (let attempt = 0; attempt < 5; attempt++) {
		const code = generateGiftCardCode();
		try {
			const [card] = await client
				.insert(giftCards)
				.values({
					// Stored normalised (no dashes) — see normaliseGiftCardCode.
					code: normaliseGiftCardCode(code),
					initialAmount: input.amount,
					balance: input.amount,
					expiresAt,
					recipientFirstName: recipient.first,
					recipientLastName: recipient.last,
					recipientName: recipient.full,
					recipientEmail: input.recipientEmail ?? null,
					message: input.message ?? null,
					buyerFirstName: buyer.first,
					buyerLastName: buyer.last,
					buyerName: buyer.full,
					buyerEmail: input.buyerEmail ?? null,
					origin: input.origin ?? 'online',
					stripeReference: input.stripeReference ?? null
				})
				.returning();
			return card;
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			if (!message.includes('gift_cards_code_unique')) throw err;
		}
	}
	throw new Error('Impossible de générer un code unique.');
}

export type IssueByHandResult =
	| { ok: true; card: GiftCard }
	| { ok: false; error: string; field: 'expiresAt' };

/** An Admin issues a card: to one person, who is also its buyer, and whose email leaves. */
export async function issueGiftCardByHand(
	input: {
		amount: number;
		/** `YYYY-MM-DD`; one year from now when empty. */
		expiryDay: string;
		recipientFirstName: string;
		recipientLastName: string;
		recipientEmail: string;
		message: string;
	},
	actorId: string
): Promise<IssueByHandResult> {
	let expiresAt: Date | undefined;
	if (input.expiryDay !== '') {
		const read = readGiftCardDay(input.expiryDay);
		// Refused before anything is written: a card is never sent already dead.
		if (!read) return { ok: false, error: GIFT_CARD_DATE_REFUSAL, field: 'expiresAt' };
		expiresAt = read;
	}
	const card = await issueGiftCard({
		amount: input.amount,
		expiresAt,
		recipientFirstName: input.recipientFirstName,
		recipientLastName: input.recipientLastName,
		recipientEmail: input.recipientEmail || null,
		message: input.message || null,
		buyerFirstName: input.recipientFirstName,
		buyerLastName: input.recipientLastName,
		buyerEmail: input.recipientEmail || null,
		origin: 'admin'
	});

	await sendGiftCardEmail({
		recipientEmail: card.recipientEmail,
		recipientName: card.recipientName,
		code: formatGiftCardCode(card.code),
		amount: card.initialAmount,
		expiry: card.expiresAt,
		message: card.message
	});

	await recordAuditLog({
		adminId: actorId,
		action: 'gift_card.issue',
		entityType: 'gift_card',
		entityId: card.id,
		metadata: { code: maskGiftCardCode(card.code), amount: card.initialAmount, origin: 'admin' }
	});
	return { ok: true, card };
}

/**
 * Look a card up by typed code (any case, spaces or dashes) and say
 * whether it can pay: active, not expired, with a balance left.
 */
export async function findUsableGiftCard(
	typedCode: string,
	/** The caller's own transaction, so a booking can read the card in the
	 * same transaction as its Reservation (issue 065). */
	tx?: typeof db
): Promise<FindUsableResult> {
	const code = normaliseGiftCardCode(typedCode);
	const [card] = await (tx ?? db)
		.select()
		.from(giftCards)
		.where(eq(giftCards.code, code))
		.limit(1);
	if (!card) return { ok: false, reason: 'unknown' };
	if (card.status === 'cancelled') return { ok: false, reason: 'cancelled' };
	if (!giftCardStillPays(card.expiresAt)) return { ok: false, reason: 'expired' };
	if (card.balance <= 0) return { ok: false, reason: 'empty' };
	return { ok: true, card };
}

export type MovementResult =
	| { ok: true; card: GiftCard }
	| { ok: false; error: string };

interface MovementInput {
	/** Positive cents to redeem; never more than the balance. */
	amount: number;
	reason: Extract<LedgerReason, 'booking' | 'door'>;
	reservationId?: string | null;
	actorId?: string | null;
	/** The caller's own transaction: the movement then locks and writes
	 * within it (issue 065), instead of opening its own. */
	tx?: typeof db;
}

/**
 * Redeem: write a negative ledger row under a row lock and lower the
 * balance by the same amount. Refuses anything above the balance, so
 * concurrent redemptions can never overspend.
 */
export async function redeemGiftCard(
	typedCode: string,
	input: MovementInput
): Promise<MovementResult> {
	return moveBalance(typedCode, { ...input, amount: -input.amount });
}

/**
 * Credit: write a positive ledger row (a refund or an Admin top-up)
 * under a row lock. Never above the initial amount.
 */
export async function creditGiftCard(
	typedCode: string,
	input: {
		amount: number;
		// 'door' reverses a door redemption when its settlement is undone
		// (issue 066), so the door rows net to what is still in use.
		reason: Extract<LedgerReason, 'refund' | 'admin_adjustment' | 'door'>;
		reservationId?: string | null;
		actorId?: string | null;
		/** The caller's own transaction (issue 065). */
		tx?: typeof db;
	}
): Promise<MovementResult> {
	return moveBalance(typedCode, { ...input, amount: input.amount });
}

async function moveBalance(
	typedCode: string,
	input: { amount: number; reason: LedgerReason; reservationId?: string | null; actorId?: string | null; tx?: typeof db }
): Promise<MovementResult> {
	const code = normaliseGiftCardCode(typedCode);
	const run = async (runner: typeof db): Promise<MovementResult> => {
		const [card] = await runner
			.select()
			.from(giftCards)
			.where(eq(giftCards.code, code))
			.limit(1)
			.for('update');
		if (!card) return { ok: false, error: 'Carte inconnue.' };
		if (card.status === 'cancelled')
			return { ok: false, error: 'Carte annulée.' };
		if (!giftCardStillPays(card.expiresAt))
			return { ok: false, error: 'Carte expirée.' };

		const next = card.balance + input.amount;
		if (next < 0)
			return { ok: false, error: 'Solde insuffisant.' };
		if (next > card.initialAmount)
			return { ok: false, error: 'Le solde dépasserait le montant initial.' };

		await runner.insert(giftCardLedger).values({
			giftCardId: card.id,
			amount: input.amount,
			reason: input.reason,
			reservationId: input.reservationId ?? null,
			actorId: input.actorId ?? null
		});
		const [updated] = await runner
			.update(giftCards)
			.set({ balance: next, updatedAt: new Date() })
			.where(eq(giftCards.id, card.id))
			.returning();
		return { ok: true, card: updated };
	};
	try {
		// Inside the caller's transaction (issue 065) the movement joins it
		// and locks the card there; on its own it stays atomic in its own.
		if (input.tx) return await run(input.tx);
		return await db.transaction(run);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		if (message.includes('gift_cards_balance_check'))
			return { ok: false as const, error: 'Solde insuffisant.' };
		throw err;
	}
}

/** A card row for a normalised code or a UUID, whichever was passed. */
async function byCodeOrId(typed: string): Promise<GiftCard | undefined> {
	const isUuid =
		/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(typed);
	const [card] = await db
		.select()
		.from(giftCards)
		.where(
			isUuid
				? eq(giftCards.id, typed)
				: eq(giftCards.code, normaliseGiftCardCode(typed))
		)
		.limit(1);
	return card;
}

/**
 * One Admin action at a time on a card, until the transaction ends. It is not the row's lock:
 * an email may take longer to leave than a statement may wait, and a payment must not.
 */
async function takeCardTurn(tx: typeof db, cardId: string): Promise<void> {
	await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`gift_card:${cardId}`}))`);
}

/** The card's row, held until the transaction ends: what is read of it stays true that long. */
async function lockCard(tx: typeof db, cardId: string): Promise<GiftCard> {
	await takeCardTurn(tx, cardId);
	const [card] = await tx
		.select()
		.from(giftCards)
		.where(eq(giftCards.id, cardId))
		.limit(1)
		.for('update');
	return card;
}

export type ExtendResult =
	| { ok: true; card: GiftCard; message: string }
	| { ok: false; error: string; field?: 'expiresAt' };

/** Move a card's last day to a day to come, later or sooner than the one it has. */
export async function extendGiftCard(
	typedCodeOrId: string,
	/** `YYYY-MM-DD`, as typed. */
	day: string,
	actorId: string
): Promise<ExtendResult> {
	const expiresAt = readGiftCardDay(day);
	if (!expiresAt) return { ok: false, error: GIFT_CARD_DATE_REFUSAL, field: 'expiresAt' };
	const found = await byCodeOrId(typedCodeOrId);
	if (!found) return { ok: false, error: 'Carte inconnue.' };

	return db.transaction(async (tx: typeof db): Promise<ExtendResult> => {
		const card = await lockCard(tx, found.id);
		if (card.status === 'cancelled')
			return { ok: false, error: 'Cette carte est annulée : sa date ne change plus.' };

		const before = dayOf(card.expiresAt, PARIS);
		const until = giftCardLastDayText(expiresAt);
		const message = day > before ? `Carte prolongée jusqu’au ${until}.` : `Carte valable jusqu’au ${until}.`;
		if (day === before) return { ok: true, card, message };

		const [updated] = await tx
			.update(giftCards)
			.set({ expiresAt, updatedAt: new Date() })
			.where(eq(giftCards.id, card.id))
			.returning();
		await recordAuditLogIn(tx, {
			adminId: actorId,
			action: 'gift_card.extend',
			entityType: 'gift_card',
			entityId: card.id,
			metadata: {
				code: maskGiftCardCode(card.code),
				expiresAt: expiresAt.toISOString(),
				...(day < before && { shortened: true })
			}
		});
		return { ok: true, card: updated, message };
	});
}

export type CancelResult =
	| { ok: true; card: GiftCard }
	| { ok: false; error: string };

/**
 * Cancel a card for good (the ledger stays for the record). Whoever asks has been told what is
 * lost: if the card's balance is no longer that amount, nothing is cancelled.
 */
export async function cancelGiftCard(
	typedCodeOrId: string,
	actorId: string,
	/** The balance the question named (minor units). */
	seenBalance: number
): Promise<CancelResult> {
	const found = await byCodeOrId(typedCodeOrId);
	if (!found) return { ok: false, error: 'Carte inconnue.' };

	return db.transaction(async (tx: typeof db): Promise<CancelResult> => {
		const card = await lockCard(tx, found.id);
		if (card.status === 'cancelled') return { ok: false, error: 'Cette carte est déjà annulée.' };
		if (card.balance !== seenBalance) {
			const left =
				card.balance > 0
					? `il reste désormais ${formatCurrency(card.balance, 'EUR', 'fr-FR')} dessus`
					: 'il ne reste plus rien dessus';
			return {
				ok: false,
				error: `Le solde de la carte a changé : ${left}. Rien n’a été annulé.`
			};
		}
		const [updated] = await tx
			.update(giftCards)
			.set({ status: 'cancelled', updatedAt: new Date() })
			.where(eq(giftCards.id, card.id))
			.returning();
		await recordAuditLogIn(tx, {
			adminId: actorId,
			action: 'gift_card.cancel',
			entityType: 'gift_card',
			entityId: card.id,
			metadata: { code: maskGiftCardCode(card.code), balance: card.balance }
		});
		return { ok: true, card: updated };
	});
}

export type ResendResult =
	| { ok: true; message: string }
	| { ok: false; error: string; field?: 'email' };

/**
 * Send the card itself again, to the address typed, which is kept on the card only once the
 * email has left. It takes the card's turn, so that no card leaves that another Admin is
 * cancelling or moving; a payment goes on meanwhile.
 */
export async function resendGiftCardEmail(
	cardId: string,
	typedAddress: string,
	actorId: string
): Promise<ResendResult> {
	const address = typedAddress.trim().toLowerCase();
	if (!z.string().email().max(255).safeParse(address).success)
		return { ok: false, error: 'Saisissez une adresse email valide.', field: 'email' };
	if (!isUuid(cardId)) return { ok: false, error: 'Carte inconnue.' };

	return db.transaction(async (tx: typeof db): Promise<ResendResult> => {
		await takeCardTurn(tx, cardId);
		const [card] = await tx.select().from(giftCards).where(eq(giftCards.id, cardId)).limit(1);
		if (!card) return { ok: false, error: 'Carte inconnue.' };
		const refusal = giftCardResendRefusal(card);
		if (refusal) return { ok: false, error: refusal };

		const holder = giftCardHolder(card);
		try {
			await sendGiftCardEmail(
				{
					recipientEmail: address,
					recipientName: holder.name,
					code: formatGiftCardCode(card.code),
					amount: card.initialAmount,
					balance: card.balance,
					expiry: card.expiresAt,
					message: card.message,
					printUrl: giftCardPrintUrl(card.id)
				},
				{ now: true }
			);
		} catch (err) {
			// The mail service's own words only: nothing of the card.
			logger.error(
				{ reason: err instanceof Error ? err.message : String(err), giftCardId: card.id },
				'Failed to send a gift card email again'
			);
			return { ok: false, error: mayHaveLeft(err) ? PERHAPS_LEFT_FR : 'L’email n’est pas parti.' };
		}

		const changed = address !== holder.email;
		if (changed) {
			// A card issued by hand has one person, both recipient and buyer.
			const alsoBuyer = card.origin === 'admin' && card.buyerEmail === card.recipientEmail;
			await tx
				.update(giftCards)
				.set({
					...(holder.who === 'buyer' ? { buyerEmail: address } : { recipientEmail: address }),
					...(holder.who === 'recipient' && alsoBuyer && { buyerEmail: address }),
					updatedAt: new Date()
				})
				.where(eq(giftCards.id, card.id));
		}
		await recordAuditLogIn(tx, {
			adminId: actorId,
			action: 'gift_card.resend',
			entityType: 'gift_card',
			entityId: card.id,
			metadata: {
				code: maskGiftCardCode(card.code),
				to: holder.who,
				...(changed && { addressChanged: true })
			}
		});
		return { ok: true, message: `Email envoyé à ${address}.` };
	});
}

export type GiftCardStatusFilter = 'active' | 'used_up' | 'expired' | 'cancelled' | 'all';

/** The Admin list, with search and the status filter (issue 063). */
export async function listGiftCards(options: {
	search?: string;
	status?: GiftCardStatusFilter;
}): Promise<GiftCard[]> {
	const conditions = [];
	const search = options.search?.trim() ?? '';
	switch (options.status) {
		case 'active':
			conditions.push(
				sql`${giftCards.status} = 'active' AND ${giftCards.balance} > 0`,
				gte(giftCards.expiresAt, giftCardCutoff())
			);
			break;
		case 'used_up':
			conditions.push(
				sql`${giftCards.status} = 'active' AND ${giftCards.balance} <= 0`
			);
			break;
		case 'expired':
			conditions.push(
				sql`${giftCards.status} = 'active'`,
				lt(giftCards.expiresAt, giftCardCutoff())
			);
			break;
		case 'cancelled':
			conditions.push(sql`${giftCards.status} = 'cancelled'`);
			break;
		case 'all':
			break;
		default:
			// No status chosen: cancelled cards are hidden, unless a search is
			// typed, so a pasted code still finds a cancelled card (issue 076).
			if (search === '') conditions.push(sql`${giftCards.status} <> 'cancelled'`);
	}
	const cards = await db
		.select()
		.from(giftCards)
		.where(conditions.length > 0 ? and(...conditions) : undefined)
		.orderBy(desc(giftCards.createdAt));
	// Cut once searched: with a search, the closest first, the newest otherwise.
	return fuzzyFilter(cards, search, (card: GiftCard) => ({
		text: [card.recipientName, card.recipientEmail, card.buyerName, card.buyerEmail],
		// Whole, or from any of its groups: « GERM-AB12 », or the four last characters.
		codes: [card.code, card.code.slice(4), card.code.slice(8)]
	})).slice(0, 200);
}

export interface GiftCardLedgerRow {
	id: string;
	amount: number;
	reason: LedgerReason;
	createdAt: Date;
	reservationId: string | null;
	actorName: string | null;
}

/** A card with its ledger, newest first, for the detail page. */
export async function getGiftCard(
	id: string
): Promise<{ card: GiftCard; ledger: GiftCardLedgerRow[] } | null> {
	if (!isUuid(id)) return null;
	const [card] = await db
		.select()
		.from(giftCards)
		.where(eq(giftCards.id, id))
		.limit(1);
	if (!card) return null;
	const ledger = await db
		.select({
			id: giftCardLedger.id,
			amount: giftCardLedger.amount,
			reason: giftCardLedger.reason,
			createdAt: giftCardLedger.createdAt,
			reservationId: giftCardLedger.reservationId,
			actorName: users.firstName
		})
		.from(giftCardLedger)
		.leftJoin(users, eq(users.id, giftCardLedger.actorId))
		.where(eq(giftCardLedger.giftCardId, id))
		.orderBy(desc(giftCardLedger.createdAt), desc(giftCardLedger.id));
	return { card, ledger };
}

/** Used by tests and the balance arithmetic (issue 065 will reuse it). */
export async function ledgerSum(cardId: string): Promise<number> {
	const [row] = await db
		.select({ total: sql<number>`coalesce(sum(${giftCardLedger.amount}), 0)::int` })
		.from(giftCardLedger)
		.where(eq(giftCardLedger.giftCardId, cardId));
	return row?.total ?? 0;
}

/** A Checkout Session as the webhook passes it, gift-card fields only. */
export interface GiftCardCheckoutSession {
	id: string;
	payment_status?: string | null;
	metadata: Record<string, string> | StripeMetadata | null;
}

type StripeMetadata = Stripe.Checkout.Session['metadata'];

function metadataValue(metadata: GiftCardCheckoutSession['metadata'], key: string): string {
	if (!metadata) return '';
	const value = (metadata as Record<string, unknown>)[key];
	return typeof value === 'string' ? value : '';
}

export function isGiftCardCheckoutSession(
	session: GiftCardCheckoutSession
): boolean {
	return metadataValue(session.metadata, 'kind') === 'gift_card';
}

/** The card issued by a Checkout Session, if any (for the success page). */
export async function findGiftCardByStripeReference(
	stripeReference: string
): Promise<GiftCard | undefined> {
	const [card] = await db
		.select()
		.from(giftCards)
		.where(eq(giftCards.stripeReference, stripeReference))
		.limit(1);
	return card;
}

/** The printable card page: keyed by the card's unguessable UUID. */
export function giftCardPrintUrl(cardId: string): string {
	return `${env.PUBLIC_URL}/carte-cadeau/imprimer/${cardId}`;
}

export type GiftCardSessionOutcome =
	| { ok: true; card: GiftCard; created: boolean }
	| { ok: false; reason: 'not_gift_card' | 'unpaid' };

/**
 * Issue the gift card a paid gift-card Checkout Session bought (issue
 * 064) — exactly once per session, even under concurrent webhook
 * deliveries. gift_cards.stripe_reference carries no unique index, so the
 * whole issue step runs in one transaction behind a session-scoped
 * advisory lock: the second delivery (or the concurrent twin) finds the
 * card already there and issues and emails nothing. Unpaid or failed
 * sessions issue nothing; a delayed method that fails later simply never
 * reaches this path.
 */
export async function handleGiftCardCheckoutSession(
	session: GiftCardCheckoutSession
): Promise<GiftCardSessionOutcome> {
	if (!isGiftCardCheckoutSession(session)) {
		return { ok: false, reason: 'not_gift_card' };
	}
	if (session.payment_status !== 'paid') {
		logger.info(
			{ checkoutSessionId: session.id, paymentStatus: session.payment_status },
			'Gift card Checkout Session not paid; nothing issued',
		);
		return { ok: false, reason: 'unpaid' };
	}

	const amount = Number(metadataValue(session.metadata, 'amount'));
	if (!Number.isInteger(amount) || amount <= 0) {
		logger.error(
			{ checkoutSessionId: session.id, amount },
			'Gift card Checkout Session carries an invalid amount',
		);
		return { ok: false, reason: 'not_gift_card' };
	}

	// Names apart; a session opened by the previous app version carries
	// only the full names, split at their first space.
	const buyer = nameFromInput({
		firstName: metadataValue(session.metadata, 'buyerFirstName'),
		lastName: metadataValue(session.metadata, 'buyerLastName'),
		name: metadataValue(session.metadata, 'buyerName'),
	});
	const recipient = nameFromInput({
		firstName: metadataValue(session.metadata, 'recipientFirstName'),
		lastName: metadataValue(session.metadata, 'recipientLastName'),
		name: metadataValue(session.metadata, 'recipientName'),
	});
	const buyerName = joinName(buyer.firstName, buyer.lastName);
	const buyerEmail = metadataValue(session.metadata, 'buyerEmail');
	const recipientName = joinName(recipient.firstName, recipient.lastName);
	const recipientEmail = metadataValue(session.metadata, 'recipientEmail') || null;
	const message = metadataValue(session.metadata, 'message') || null;
	const delivery = metadataValue(session.metadata, 'delivery') === 'recipient'
		? 'recipient'
		: 'buyer';

	const outcome = await db.transaction(async (tx: typeof db) => {
			// One issuer per session, even when two deliveries race: the
			// transaction lock serialises them on the session id.
			await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${session.id}))`);

			const existing = await findGiftCardByStripeReferenceIn(tx, session.id);
			if (existing) return { ok: true as const, card: existing, created: false };

			const card = await issueGiftCard(
				{
					amount,
					recipientFirstName: recipient.firstName,
					recipientLastName: recipient.lastName,
					recipientEmail,
					message,
					buyerFirstName: buyer.firstName,
					buyerLastName: buyer.lastName,
					buyerEmail,
					origin: 'online',
					stripeReference: session.id
				},
				tx
			);
			return { ok: true as const, card, created: true };
		});

	if (outcome.ok && !outcome.created) {
		logger.info(
			{ checkoutSessionId: session.id, code: maskGiftCardCode(outcome.card.code) },
			'Gift card already issued for this Checkout Session; nothing sent',
		);
		return outcome;
	}

	const card = outcome.ok ? outcome.card : undefined;
	if (!card) return outcome;
	const printUrl = giftCardPrintUrl(card.id);
	// The card email goes to the buyer when delivery is "to me", else to
	// the recipient; the receipt always goes to the buyer. Best effort —
	// a failure is logged, never thrown (the card is already issued).
	const cardEmailTo = delivery === 'recipient' ? recipientEmail : buyerEmail;
	try {
		await sendGiftCardEmail({
			recipientEmail: cardEmailTo,
			recipientName: delivery === 'recipient' ? recipientName : buyerName,
			code: formatGiftCardCode(card.code),
			amount: card.initialAmount,
			expiry: card.expiresAt,
			message: card.message,
			printUrl
		});
	} catch (err) {
		logger.error({ err, to: cardEmailTo }, 'Failed to send gift card email');
	}
	try {
		await sendGiftCardReceiptEmail({
			buyerEmail,
			buyerName,
			recipientName,
			recipientEmail,
			amount: card.initialAmount,
			delivery,
			printUrl
		});
	} catch (err) {
		logger.error({ err, to: buyerEmail }, 'Failed to send gift card receipt');
	}
	return outcome;
}

async function findGiftCardByStripeReferenceIn(
	tx: typeof db,
	stripeReference: string
): Promise<GiftCard | undefined> {
	const [card] = await tx
		.select()
		.from(giftCards)
		.where(eq(giftCards.stripeReference, stripeReference))
		.limit(1);
	return card;
}

/** How much of a Reservation's gift-card share was already credited back
 * (its `refund` ledger rows): the guard that keeps a credit-back once. */
async function refundedGiftCardShare(
	runner: typeof db,
	reservationId: string
): Promise<number> {
	const [row] = await runner
		.select({ total: sql<number>`coalesce(sum(${giftCardLedger.amount}), 0)::int` })
		.from(giftCardLedger)
		.where(and(
			eq(giftCardLedger.reservationId, reservationId),
			eq(giftCardLedger.reason, 'refund')
		));
	return row?.total ?? 0;
}

/** What a Reservation's gift card can still be credited back: its recorded
 * card share minus what was already refunded to the card. */
async function creditableGiftCardShare(
	runner: typeof db,
	reservationId: string
): Promise<number> {
	const [reservation] = await runner
		.select({ giftCardAmount: reservations.giftCardAmount })
		.from(reservations)
		.where(eq(reservations.id, reservationId))
		.limit(1);
	if (!reservation || reservation.giftCardAmount <= 0) return 0;
	const refunded = await refundedGiftCardShare(runner, reservationId);
	return Math.max(0, reservation.giftCardAmount - refunded);
}

/**
 * Credit a Reservation's gift-card share back to its card (issue 065):
 * called when a pending Reservation expires or its payment fails (the
 * whole share), and by cancellation refunds (capped at `limit`, the
 * refund the policy gives). Writes under the card's row lock, inside the
 * caller's transaction, never above the initial amount (a card partly
 * spent elsewhere keeps the difference out), and never twice: the share
 * already refunded is subtracted first. Returns what was credited (0
 * when the Reservation used no card, or nothing was left to credit).
 */
export async function creditReservationGiftCardShare(
	runner: typeof db,
	reservationId: string,
	/** The most to credit now (minor units); the whole share by default. */
	limit: number = Number.MAX_SAFE_INTEGER
): Promise<number> {
	// Serialise credit-backs of one Reservation: the share already refunded
	// is read under this lock, so it is never credited twice.
	await runner
		.select({ id: reservations.id })
		.from(reservations)
		.where(eq(reservations.id, reservationId))
		.for('update');
	const creditable = await creditableGiftCardShare(runner, reservationId);
	const toCredit = Math.min(creditable, limit);
	if (toCredit <= 0) return 0;

	// The card the booking redeemed, found through its ledger row.
	const [bookingRow] = await runner
		.select({ giftCardId: giftCardLedger.giftCardId })
		.from(giftCardLedger)
		.where(and(
			eq(giftCardLedger.reservationId, reservationId),
			eq(giftCardLedger.reason, 'booking')
		))
		.limit(1);
	if (!bookingRow) return 0;

	const [card] = await runner
		.select()
		.from(giftCards)
		.where(eq(giftCards.id, bookingRow.giftCardId))
		.limit(1)
		.for('update');
	if (!card || card.status === 'cancelled') return 0;

	// Never above the initial amount, whatever the card spent meanwhile.
	const room = card.initialAmount - card.balance;
	const amount = Math.min(toCredit, room);
	if (amount <= 0) return 0;

	await runner.insert(giftCardLedger).values({
		giftCardId: card.id,
		amount,
		reason: 'refund',
		reservationId
	});
	await runner
		.update(giftCards)
		.set({ balance: card.balance + amount, updatedAt: new Date() })
		.where(eq(giftCards.id, card.id));
	return amount;
}

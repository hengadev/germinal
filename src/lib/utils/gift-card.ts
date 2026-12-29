/**
 * Pure helpers for gift card codes (issue 063). The card's code is
 * unguessable: random characters from an alphabet with no ambiguous
 * glyph (no 0/O, no 1/I), shown in groups like GERM-XXXX-XXXX and
 * matched case-insensitively after stripping spaces and dashes.
 */
import { formatCurrency } from './currency.ts';
import { addDays, dayOf, dayStart } from './event-time.ts';
import { formatDay, PARIS } from './french-dates.ts';

// No 0/O (zero/oh) and no 1/I (one/eye): both pairs look alike in print.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const GIFT_CARD_CODE_PREFIX = 'GERM';

/** One group of four random characters. Web Crypto, so this module also
 * loads in the browser (the Admin pages format codes with it); 256 is a
 * multiple of the 32-letter alphabet, so `byte % 32` is unbiased. */
function randomGroup(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(4));
	return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

/** A fresh code, e.g. `GERM-7ZK9-M3XT`. */
export function generateGiftCardCode(): string {
	return `${GIFT_CARD_CODE_PREFIX}-${randomGroup()}-${randomGroup()}`;
}

/**
 * Normalise a typed or scanned code for lookup and storage: uppercase,
 * without spaces or dashes (`germ 7zk9-m3xt` → `GERM7ZK9M3XT`).
 */
export function normaliseGiftCardCode(input: string): string {
	return input.toUpperCase().replace(/[\s-]/g, '');
}

/** The code as shown to humans: uppercase groups (GERM-XXXX-XXXX). */
export function formatGiftCardCode(code: string): string {
	const normalised = normaliseGiftCardCode(code);
	if (normalised.length !== 12) return code;
	return `${normalised.slice(0, 4)}-${normalised.slice(4, 8)}-${normalised.slice(8, 12)}`;
}

/**
 * Split a Deposit (minor units) between a gift card's balance and
 * Stripe (issue 065): the card pays first, up to its balance, and Stripe
 * charges only the rest (0 when the card covers the whole Deposit).
 */
export function splitDeposit(
	deposit: number,
	cardBalance: number
): { card: number; stripe: number } {
	const safeDeposit = Math.max(0, deposit);
	const card = Math.min(safeDeposit, Math.max(0, cardBalance));
	return { card, stripe: safeDeposit - card };
}

/**
 * The invariant every movement maintains: the balance equals the initial
 * amount plus the ledger (negative used, positive credited).
 */
export function computeGiftCardBalance(initialAmount: number, movements: number[]): number {
	return movements.reduce((balance, amount) => balance + amount, initialAmount);
}

/**
 * For logs and the audit trail: never the full code, only the last four
 * characters (`GERM…M3XT`).
 */
export function maskGiftCardCode(code: string): string {
	const normalised = normaliseGiftCardCode(code);
	return `GERM…${normalised.slice(-4)}`;
}

/**
 * A card ending before this instant no longer pays. The last day counts whole, in Paris: the hour
 * stored with `expiresAt` says nothing, only its day does. The lists ask the database with it.
 */
export function giftCardCutoff(now: Date = new Date()): Date {
	return dayStart(dayOf(now, PARIS), PARIS);
}

/** The one rule of « does this card's date still let it pay ». */
export function giftCardStillPays(expiresAt: Date | string, now: Date = new Date()): boolean {
	return new Date(expiresAt).getTime() >= giftCardCutoff(now).getTime();
}

export type GiftCardState = 'cancelled' | 'expired' | 'used_up' | 'active';

export function giftCardState(
	card: { status: string; expiresAt: Date | string; balance: number },
	now: Date = new Date()
): GiftCardState {
	if (card.status === 'cancelled') return 'cancelled';
	if (!giftCardStillPays(card.expiresAt, now)) return 'expired';
	return card.balance <= 0 ? 'used_up' : 'active';
}

/** The first day a card can be issued or extended to: tomorrow in Paris. */
export function firstGiftCardDay(now: Date = new Date()): string {
	return addDays(dayOf(now, PARIS), 1);
}

export const GIFT_CARD_DATE_REFUSAL = 'Choisissez une date à venir.';

/** The typed day as it is stored (at noon), or null when it is not a day to come. */
export function readGiftCardDay(day: string, now: Date = new Date()): Date | null {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < firstGiftCardDay(now)) return null;
	const stored = new Date(`${day}T12:00:00`);
	// « 30 février » would otherwise be read as a day of March.
	if (Number.isNaN(stored.getTime()) || dayOf(stored, PARIS) !== day) return null;
	return stored;
}

/** The last day a card pays, « 1er juin 2028 ». */
export function giftCardLastDayText(expiresAt: Date | string): string {
	return formatDay(dayOf(expiresAt, PARIS), { day: 'numeric', month: 'long', year: 'numeric' });
}

/** What cancelling a card loses, as the question says it. */
export function giftCardLossText(balance: number): string {
	const end = 'Personne n’est prévenu. C’est définitif.';
	if (balance <= 0) return end;
	return `Il reste ${formatCurrency(balance, 'EUR', 'fr-FR')} sur cette carte. Ils seront perdus, et l’acheteur ne sera pas remboursé. ${end}`;
}

/**
 * Who the card itself (with its code) goes to. A recipient's address is kept only when the card
 * was sent straight to them: without one, it went to the buyer, and goes there again.
 */
export function giftCardHolder(card: {
	recipientEmail: string | null;
	recipientName: string | null;
	buyerEmail: string | null;
	buyerName: string | null;
}): { who: 'recipient' | 'buyer'; email: string; name: string | null } {
	if (!card.recipientEmail && card.buyerEmail)
		return { who: 'buyer', email: card.buyerEmail, name: card.buyerName };
	return { who: 'recipient', email: card.recipientEmail ?? '', name: card.recipientName };
}

/** Why a card's email cannot be sent again, or null when it can. */
export function giftCardResendRefusal(
	card: { status: string; expiresAt: Date | string },
	now: Date = new Date()
): string | null {
	if (card.status === 'cancelled') return 'Cette carte est annulée : son email ne part plus.';
	if (!giftCardStillPays(card.expiresAt, now))
		return `Cette carte a expiré, elle était valable jusqu’au ${giftCardLastDayText(card.expiresAt)} : son email ne part plus. Prolongez-la d’abord.`;
	return null;
}

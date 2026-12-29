import { and, eq, isNull } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';
import { db } from '../db';
import { waitlist } from '../db/schema';

/**
 * Whether someone of the Waitlist has been told, in `notified` and `notified_at`:
 *
 * - `false`: waiting;
 * - `true` without a date: their message is on its way, and nobody else may write to them. It
 *   stays so when the answer is lost: they may have been told, and are never told twice;
 * - `true` with a date: told, since then.
 *
 * Apart from `waitlist.ts`, which the queue of emails would import in a circle.
 */

const onItsWay = (id: string) => and(eq(waitlist.id, id), eq(waitlist.notified, true), isNull(waitlist.notifiedAt));

/** The message has left, even one that was refused before and is sent again by hand. */
export async function markTold(id: string): Promise<void> {
	await db
		.update(waitlist)
		.set({ notified: true, notifiedAt: new Date() })
		.where(and(eq(waitlist.id, id), isNull(waitlist.notifiedAt)));
}

/** The message did not leave: they wait again, at their place in the line. */
export async function waitsAgain(id: string): Promise<void> {
	await db.update(waitlist).set({ notified: false }).where(onItsWay(id));
}

/** What an email of the queue knows of the Waitlist entry it is for, if it is for one. */
export function waitlistEntryOf(metadata: unknown): { id: string; textMayHaveLeft: boolean } | null {
	let known = metadata;
	// Written with JSON.stringify into a jsonb column: it comes back as a text.
	if (typeof known === 'string') {
		try {
			known = JSON.parse(known);
		} catch {
			return null;
		}
	}
	const { waitlistEntryId: id, textMayHaveLeft } = (known ?? {}) as { waitlistEntryId?: unknown; textMayHaveLeft?: unknown };
	return typeof id === 'string' ? { id, textMayHaveLeft: textMayHaveLeft === true } : null;
}

/** What became of an email of the queue, once and for all. Never throws: the email stays as it was noted. */
export async function settleWaitlistEmail(metadata: unknown, outcome: 'left' | 'refused' | 'unknown'): Promise<void> {
	const entry = waitlistEntryOf(metadata);
	if (!entry || outcome === 'unknown' || (outcome === 'refused' && entry.textMayHaveLeft)) return;
	const { id } = entry;
	try {
		await (outcome === 'left' ? markTold(id) : waitsAgain(id));
	} catch (err) {
		logger.error({ err, waitlistEntryId: id }, '[Waitlist] Failed to note what became of a message');
	}
}

import { db } from '../db';
import { auditLog, users } from '../db/schema';
import { logger } from '#lib/server/logger.ts';
import { and, desc, eq, sql } from 'drizzle-orm';

/**
 * Known audit actions for the tracked destructive/sensitive admin operations.
 * The `action` column is a plain varchar (not a DB enum) so new action types
 * can be logged without a migration - this union just gives call sites
 * autocomplete/typo-safety.
 */
export type AuditAction =
	| 'reservation.cancel'
	| 'reservation.refund'
	| 'reservation.refund_failed'
	| 'event.delete'
	| 'session.delete'
	| 'talent.delete'
	| 'settings.update'
	| 'gift_card.resend'
	| (string & {});

export type AuditEntityType = 'reservation' | 'event' | 'session' | 'talent' | 'settings' | (string & {});

interface RecordAuditLogInput {
	/** The line's own id, when what it tells could be written twice: the second time writes nothing. */
	id?: string;
	/** id of the acting Admin (locals.user.id after requireAdmin); null for a Guest */
	adminId: string | null;
	action: AuditAction;
	entityType: AuditEntityType;
	entityId?: string | null;
	metadata?: Record<string, unknown> | null;
}

/**
 * Lightweight insert helper for the audit_log table. Called directly from
 * each destructive/sensitive admin action site (reservation cancel/refund,
 * event/session/talent delete, settings changes) - no middleware/wrapper.
 *
 * Audit logging must never block or fail the primary action, so failures
 * here are swallowed and logged rather than thrown.
 */
export async function recordAuditLog(input: RecordAuditLogInput): Promise<void> {
	try {
		await write(db, input);
	} catch (err) {
		failed(err, input);
	}
}

/**
 * The same line, written inside the action's own transaction: it is kept only if the action
 * is. It has its own savepoint, so that a line the database refuses is undone alone.
 */
export async function recordAuditLogIn(tx: typeof db, input: RecordAuditLogInput): Promise<void> {
	try {
		await tx.transaction(async (savepoint: typeof db) => write(savepoint, input));
	} catch (err) {
		failed(err, input);
	}
}

async function write(on: typeof db, input: RecordAuditLogInput) {
	await on.insert(auditLog).values({
		id: input.id,
		adminId: input.adminId,
		action: input.action,
		entityType: input.entityType,
		entityId: input.entityId ?? null,
		metadata: input.metadata ?? null,
		// Not the start of the transaction: two lines of one save stay in the order they were written.
		createdAt: sql`clock_timestamp()`,
	}).onConflictDoNothing();
}

function failed(err: unknown, input: RecordAuditLogInput) {
	logger.error(
		{ err, action: input.action, entityType: input.entityType, entityId: input.entityId },
		'[AuditLog] Failed to record audit entry'
	);
}

/** The last time an action was done to something, and by whom; null for a deleted account. */
export async function lastAuditEntry(action: AuditAction, entityId: string) {
	const [entry] = await db
		.select({ at: auditLog.createdAt, firstName: users.firstName, lastName: users.lastName })
		.from(auditLog)
		.leftJoin(users, eq(users.id, auditLog.adminId))
		.where(and(eq(auditLog.action, action), eq(auditLog.entityId, entityId)))
		.orderBy(desc(auditLog.createdAt))
		.limit(1);
	if (!entry) return null;
	return { at: entry.at, by: [entry.firstName, entry.lastName].filter(Boolean).join(' ') || null };
}

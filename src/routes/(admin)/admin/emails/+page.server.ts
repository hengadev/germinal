import { env } from '#lib/server/env.ts';
import { fail } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { PageServerLoad, Actions } from './$types';
import { oneOf } from '#lib/utils/one-of.ts';
import { isUuid } from '#lib/utils/uuid.ts';

export const load: PageServerLoad = async ({ url, locals }) => {
	requireAdmin(locals);
	if (env.USE_MOCK_DATA) {
		// Mock mode - return empty array
		return {
			emails: [],
			filters: { status: '', type: '' }
		};
	}

	// Database mode - use actual database
	const { db } = await import('#lib/server/db/index.ts');
	const { emailQueue } = await import('#lib/server/db/schema.ts');
	const { desc, eq, and, isNull } = await import('drizzle-orm');

	// A value written by hand in the address is not a filter.
	const statusFilter = oneOf(url.searchParams.get('status'), ['pending', 'sent', 'failed']);
	const typeFilter = oneOf(url.searchParams.get('type'), ['ticket_confirmation', 'contact_notification', 'event_reminder', 'dispute_alert']);

	// Build query conditions
	const conditions = [];

	if (statusFilter) {
		conditions.push(eq(emailQueue.status, statusFilter));
	}

	if (typeFilter) {
		conditions.push(eq(emailQueue.type, typeFilter));
	}

	const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

	const allEmails = await db.query.emailQueue.findMany({
		where: whereClause,
		orderBy: [desc(emailQueue.createdAt)],
		limit: 100, // Limit to most recent 100 emails
	});

	return {
		emails: allEmails.map((e: typeof allEmails[number]) => ({
			id: e.id,
			type: e.type,
			recipient: e.recipient,
			subject: e.subject,
			textBody: e.textBody?.substring(0, 200) + '...',
			htmlBody: e.htmlBody?.substring(0, 200) + '...',
			status: e.status,
			attempts: e.attempts,
			maxAttempts: e.maxAttempts,
			lastError: e.lastError,
			createdAt: e.createdAt.toISOString(),
			lastAttemptAt: e.lastAttemptAt?.toISOString(),
			sentAt: e.sentAt?.toISOString(),
			metadata: e.metadata
		})),
		filters: {
			status: statusFilter,
			type: typeFilter
		}
	};
};

export const actions: Actions = {
	retry: async ({ request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Email queued for retry (mock)' };
		}

		const formData = await request.formData();
		const emailId = formData.get('emailId') as string;

		if (!emailId) {
			return fail(400, { error: 'Email ID is required' });
		}

		// The one way to send an email again: once, and never a link to a password.
		const { failedEmails } = await import('#lib/server/services/failed-emails.ts');
		const { sendFailedEmail } = await import('#lib/server/services/failed-email-sending.ts');
		const [email] = isUuid(emailId) ? await failedEmails({ only: emailId }) : [];
		if (!email) return fail(409, { error: 'Cet email n’est plus à renvoyer.' });
		const outcome = await sendFailedEmail({ id: email.id, version: email.version, shown: email.to ?? '', actorId: locals.user!.id });
		return outcome.ok ? { success: true, message: outcome.message } : fail(409, { error: outcome.error });
	},

	delete: async ({ request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Email deleted (mock)' };
		}

		const formData = await request.formData();
		const emailId = formData.get('emailId') as string;

		if (!emailId) {
			return fail(400, { error: 'Email ID is required' });
		}

		try {
			const { db } = await import('#lib/server/db/index.ts');
			const { emailQueue } = await import('#lib/server/db/schema.ts');
			const { eq } = await import('drizzle-orm');

			await db.delete(emailQueue)
				.where(eq(emailQueue.id, emailId));

			return { success: true, message: 'Email deleted' };
		} catch (err) {
			return fail(400, { error: err instanceof Error ? err.message : 'Failed to delete email' });
		}
	},

	deleteOld: async ({ locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) {
			return { success: true, message: 'Old emails deleted (mock)' };
		}

		try {
			const { db } = await import('#lib/server/db/index.ts');
			const { emailQueue } = await import('#lib/server/db/schema.ts');
			const { and, eq, lt } = await import('drizzle-orm');

			// Delete emails older than 30 days that were successfully sent
			const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

			const result = await db.delete(emailQueue)
				.where(and(
					eq(emailQueue.status, 'sent'),
					lt(emailQueue.sentAt, thirtyDaysAgo)
				));

			return { success: true, message: 'Old sent emails deleted' };
		} catch (err) {
			return fail(400, { error: err instanceof Error ? err.message : 'Failed to delete old emails' });
		}
	},
};

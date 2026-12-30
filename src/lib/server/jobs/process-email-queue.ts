import { db } from '../db';
import { emailQueue } from '../db/schema';
import { eq } from 'drizzle-orm';
import { env, isBrevoConfigured } from '../env';
import { emailLogger } from '../logger';
import { getCachedSiteSettings } from '../services/site-settings';
import { sendBrevoEmail } from '../services/brevo';
import { settleWaitlistEmail } from '../services/waitlist-told';
import { mayHaveLeft } from '../may-have-left';
import type { EmailKind } from '#lib/utils/email-kinds.ts';

/**
 * Calculate the next retry time based on exponential backoff
 */
function calculateRetryTime(attempts: number): Date {
	const backoffMinutes = 5 * Math.pow(2, attempts);
	const retryTime = new Date(Date.now() - backoffMinutes * 60 * 1000);
	return retryTime;
}

/** The sender email is configurable from the admin settings page; fall back to the
 * env-configured default when no override has been set. */
async function senderEmail(): Promise<string> {
	try {
		const settings = await getCachedSiteSettings();
		if (settings?.senderEmail) return settings.senderEmail;
	} catch (err) {
		emailLogger.warn({ err }, '[Email Queue] Failed to read sender email setting, falling back to env default');
	}
	return env.SMTP_FROM_EMAIL;
}

async function handToBrevo(
	sender: string,
	email: { recipient: string; subject: string; textBody: string; htmlBody: string }
) {
	// Replies go to the contact inbox: the sender (noreply@) has no mailbox.
	await sendBrevoEmail(env.BREVO_API_KEY, {
		sender: { email: sender, name: env.SMTP_FROM_NAME },
		to: [{ email: email.recipient }],
		replyTo: { email: env.CONTACT_EMAIL, name: env.SMTP_FROM_NAME },
		subject: email.subject,
		textContent: email.textBody,
		htmlContent: email.htmlBody,
	});
}

/** Hands an email that the queue keeps to Brevo, now, and throws when it is not taken. The caller
 * has marked it as its own before, and notes what became of it. */
export async function sendKeptEmail(email: Parameters<typeof handToBrevo>[1]): Promise<void> {
	await handToBrevo(await senderEmail(), email);
}

/**
 * Process pending emails in the queue with exponential backoff retry
 */
export async function processEmailQueue() {
	if (!isBrevoConfigured()) {
		emailLogger.debug('[Email Queue] Brevo not configured, skipping queue processing');
		return { processed: 0, sent: 0, failed: 0 };
	}

	const allPendingEmails = await db.query.emailQueue.findMany({
		where: eq(emailQueue.status, 'pending'),
	});

	const now = new Date();
	const pendingEmails = allPendingEmails.filter((email: { attempts: number; maxAttempts: number; lastAttemptAt: Date | null }) => {
		if (email.attempts >= email.maxAttempts) {
			return false;
		}

		if (!email.lastAttemptAt) {
			return true;
		}

		const retryTime = calculateRetryTime(email.attempts);
		return email.lastAttemptAt < retryTime;
	}).slice(0, 10);

	if (pendingEmails.length === 0) {
		return { processed: 0, sent: 0, failed: 0 };
	}

	emailLogger.info({ count: pendingEmails.length }, '[Email Queue] Processing pending emails');

	let sentCount = 0;
	let failedCount = 0;

	const sender = await senderEmail();

	for (const email of pendingEmails) {
		try {
			await handToBrevo(sender, email);

			// Mark as sent
			await db.update(emailQueue)
				.set({
					status: 'sent',
					sentAt: new Date(),
					lastAttemptAt: new Date(),
				})
				.where(eq(emailQueue.id, email.id));
			await settleWaitlistEmail(email.metadata, 'left');

			emailLogger.info({ emailId: email.id, type: email.type, recipient: email.recipient }, '[Email Queue] Email sent successfully');
			sentCount++;
		} catch (error) {
			const newAttempts = email.attempts + 1;
			const newStatus = newAttempts >= email.maxAttempts ? 'failed' : 'pending';
			const errorMsg = error instanceof Error ? error.message : 'Unknown error';

			await db.update(emailQueue)
				.set({
					attempts: newAttempts,
					status: newStatus,
					lastError: errorMsg,
					lastAttemptAt: new Date(),
				})
				.where(eq(emailQueue.id, email.id));

			const isFinalFailure = newStatus === 'failed';
			if (isFinalFailure) await settleWaitlistEmail(email.metadata, mayHaveLeft(error) ? 'unknown' : 'refused');
			emailLogger.error({
				emailId: email.id,
				type: email.type,
				attempt: newAttempts,
				isFinalFailure,
				error: errorMsg,
			}, '[Email Queue] Email send failed');

			failedCount++;
		}
	}

	return { processed: pendingEmails.length, sent: sentCount, failed: failedCount };
}

/**
 * Queue an email for sending (with automatic retry)
 */
export async function queueEmail(data: {
	type: EmailKind;
	recipient: string;
	subject: string;
	textBody: string;
	htmlBody: string;
	metadata?: Record<string, unknown>;
}, executor: Pick<typeof db, 'insert'> = db) {
	await executor.insert(emailQueue).values({
		type: data.type,
		recipient: data.recipient,
		subject: data.subject,
		textBody: data.textBody,
		htmlBody: data.htmlBody,
		metadata: data.metadata ? JSON.stringify(data.metadata) : null,
	});

	emailLogger.info({ type: data.type, recipient: data.recipient }, '[Email Queue] Email queued');
}

/**
 * Send while whoever asks waits, and throw when Brevo does not take it. The email is kept in the
 * queue's list as sent or failed, never as pending: whoever was told that it did not leave must
 * not see it leave later.
 */
export async function sendEmailNow(data: Parameters<typeof queueEmail>[0]) {
	const keep = async (outcome: { status: 'sent' | 'failed'; lastError?: string }) => {
		try {
			await db.insert(emailQueue).values({
				...data,
				metadata: data.metadata ? JSON.stringify(data.metadata) : null,
				attempts: 1,
				maxAttempts: 1,
				lastAttemptAt: new Date(),
				sentAt: outcome.status === 'sent' ? new Date() : null,
				...outcome,
			});
		} catch (err) {
			// What Brevo answered stands, whether it could be noted or not.
			// The database's error quotes what was being written, a gift card's code among it.
			const said = data.type === 'gift_card' ? undefined : err;
			emailLogger.error({ err: said, type: data.type }, '[Email Queue] Failed to note an email sent at once');
		}
	};

	try {
		await handToBrevo(await senderEmail(), data);
	} catch (error) {
		await keep({ status: 'failed', lastError: error instanceof Error ? error.message : 'Unknown error' });
		throw error;
	}
	await keep({ status: 'sent' });
}

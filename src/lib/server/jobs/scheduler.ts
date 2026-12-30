import { PgBoss } from 'pg-boss';
import { logger } from '#lib/server/logger.ts';
import { env } from '../env';
import { cleanupExpiredReservations } from './cleanup-expired-reservations';
import { processEmailQueue } from './process-email-queue';
import { deleteExpiredSessions } from '../session';
import { sendEventReminders } from './send-event-reminders';
import { cleanupOrphanedMedia } from './cleanup-orphaned-media';
import { purgePersonalData } from './purge-personal-data';
import { expireClosedWaitlists } from './expire-closed-waitlists';
import { tellEndedWaitlists } from './tell-ended-waitlists';
import { cleanupEmptyDrafts } from './cleanup-empty-drafts';
import { sendThankYouEmails } from './send-thank-you-emails';

let boss: PgBoss | null = null;

/**
 * Initialize the job scheduler using pg-boss
 * Uses PostgreSQL as the job queue backend
 */
export async function initJobScheduler() {
	if (boss) {
		logger.info('⚠️  Job scheduler already initialized');
		return boss;
	}

	// Skip in mock mode
	if (env.USE_MOCK_DATA) {
		logger.info('[Job Scheduler] Skipping initialization in mock mode');
		return null;
	}

	// Retries, expiry and retention are queue options since pg-boss 10, and
	// concurrency is localConcurrency: the queues run on pg-boss's defaults
	// (2 retries, no delay, a job expires after 15 minutes, completed jobs
	// kept 7 days, one job at a time).
	boss = new PgBoss({
		connectionString: env.DATABASE_URL,
		schema: 'pgboss', // Separate schema for job tables
	});

	boss.on('error', (error: Error) => {
		logger.error({ err: error }, '[Job Scheduler] Error');
	});

	await boss.start();
	logger.info('✅ Job scheduler started');

	// Create queues explicitly (required in pg-boss v12+)
	const queues = [
		'cleanup-expired-reservations',
		'cleanup-expired-sessions',
		'process-email-queue',
		'send-event-reminders',
		'cleanup-orphaned-media',
		'purge-personal-data',
		'expire-closed-waitlists',
		'tell-ended-waitlists',
		'cleanup-empty-drafts',
		'send-thank-you-emails',
	];
	for (const queue of queues) {
		await boss.createQueue(queue);
	}

	// Register job handlers
	await boss.work('cleanup-expired-reservations', async () => {
		logger.info('[Job] Running cleanup-expired-reservations');
		const result = await cleanupExpiredReservations();
		return { cleaned: result.cleaned };
	});

	await boss.work('cleanup-expired-sessions', async () => {
		logger.info('[Job] Running cleanup-expired-sessions');
		const deleted = await deleteExpiredSessions();
		return { deleted };
	});

	await boss.work('process-email-queue', async () => {
		logger.info('[Job] Running process-email-queue');
		const result = await processEmailQueue();
		return { processed: result.processed, sent: result.sent, failed: result.failed };
	});

	await boss.work('send-event-reminders', async () => {
		logger.info('[Job] Running send-event-reminders');
		const result = await sendEventReminders();
		return { processed: result.processed, sent1Week: result.sent1Week, sent1Day: result.sent1Day, failed: result.failed };
	});

	await boss.work('cleanup-orphaned-media', async () => {
		logger.info('[Job] Running cleanup-orphaned-media');
		const result = await cleanupOrphanedMedia();
		return { deleted: result.deleted, failed: result.failed };
	});

	await boss.work('purge-personal-data', async () => {
		logger.info('[Job] Running purge-personal-data');
		return { ...(await purgePersonalData()) };
	});

	await boss.work('expire-closed-waitlists', async () => {
		logger.info('[Job] Running expire-closed-waitlists');
		return { ...(await expireClosedWaitlists()) };
	});

	await boss.work('tell-ended-waitlists', async () => {
		logger.info('[Job] Running tell-ended-waitlists');
		return { ...(await tellEndedWaitlists()) };
	});

	await boss.work('cleanup-empty-drafts', async () => {
		logger.info('[Job] Running cleanup-empty-drafts');
		const result = await cleanupEmptyDrafts();
		return { deleted: result.deleted };
	});

	await boss.work('send-thank-you-emails', async () => {
		logger.info('[Job] Running send-thank-you-emails');
		const result = await sendThankYouEmails();
		return { sent: result.sent, failed: result.failed };
	});

	// Schedule recurring jobs using cron syntax
	// Every 5 minutes
	await boss.schedule('cleanup-expired-reservations', '*/5 * * * *');
	// Every hour
	await boss.schedule('cleanup-expired-sessions', '0 * * * *');
	// Every 2 minutes
	await boss.schedule('process-email-queue', '*/2 * * * *');
	// Daily at 9 AM
	await boss.schedule('send-event-reminders', '0 9 * * *');
	// Daily at 3 AM
	await boss.schedule('cleanup-orphaned-media', '0 3 * * *');
	// Daily at 4 AM: GDPR retention (purge-personal-data.ts)
	await boss.schedule('purge-personal-data', '0 4 * * *');
	// Every 5 minutes: a Seating's Waitlist stops when its Booking Window closes (035)
	await boss.schedule('expire-closed-waitlists', '*/5 * * * *');
	// Hourly: a request that ran out without a place is told once (076)
	await boss.schedule('tell-ended-waitlists', '0 * * * *');
	// Hourly: empty Drafts left alone for a day disappear (015, ADR 0010)
	await boss.schedule('cleanup-empty-drafts', '0 * * * *');
	// Hourly: the morning after a Day, the Thank-you email goes out (054)
	await boss.schedule('send-thank-you-emails', '0 * * * *');

	logger.info('✅ Jobs scheduled');

	return boss;
}

/**
 * Stop the job scheduler gracefully
 */
export async function stopJobScheduler() {
	if (boss) {
		await boss.stop();
		boss = null;
		logger.info('✅ Job scheduler stopped');
	}
}

/**
 * Schedule a one-off job to run immediately
 */
export async function scheduleJob<T extends object>(name: string, data?: T) {
	if (!boss) {
		throw new Error('Job scheduler not initialized. Call initJobScheduler() first.');
	}

	await boss.send(name, data);
	logger.info(`[Job Scheduler] Scheduled job: ${name}`);
}

/**
 * Get the pg-boss instance for advanced usage
 */
export function getJobScheduler(): PgBoss | null {
	return boss;
}

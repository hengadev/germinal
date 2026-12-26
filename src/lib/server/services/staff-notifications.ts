/**
 * What tells a Staff member about their work: a new Assignment, a new Task.
 * Always by email, and by SMS too when they have a phone on file. In French
 * like the Staff app, with the Event named as it is there.
 *
 * Callers should catch and log: a message that fails never undoes the work.
 */
import { eq } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';
import { formatSeatingDateTime } from '#lib/utils/event-time.ts';
import { formatProjectDates } from '#lib/utils/project-dates.ts';
import { db } from '../db';
import { events } from '../db/schema';

interface StaffMember {
	email: string;
	firstName: string;
	lastName: string;
	phone: string | null;
}

/** An Event as these messages name it. */
export interface NotifiedEvent {
	id: string;
	title: string;
	/** « 25–26 décembre 2026 », or empty for an Event that has no Day yet. */
	dates: string;
}

async function loadEvent(eventId: string): Promise<NotifiedEvent & { timeZone: string }> {
	const event = await db.query.events.findFirst({
		where: eq(events.id, eventId),
		columns: { titleFr: true, titleEn: true, timeZone: true },
		with: { days: { columns: { date: true } } },
	});
	if (!event) throw new Error('Event not found');

	return {
		id: eventId,
		title: event.titleFr || event.titleEn || 'Événement sans titre',
		dates: formatProjectDates(event.days.map((day: { date: string }) => String(day.date)), 'fr'),
		timeZone: event.timeZone,
	};
}

/** Tells a Staff member that they are on the team of an Event. */
export async function notifyAssignment(person: StaffMember, eventId: string, roleName: string): Promise<void> {
	const { firstName, lastName, email, phone } = person;
	const event = await loadEvent(eventId);

	await Promise.all([
		import('./email')
			.then(({ sendStaffAssignmentEmail }) => sendStaffAssignmentEmail({ firstName, lastName, email, event, roleName }))
			.catch((err) => logger.error({ err }, 'Failed to send staff assignment email')),
		phone &&
			import('./sms')
				.then(({ sendStaffAssignmentSMS }) => sendStaffAssignmentSMS({ phone, firstName, event, roleName }))
				.catch((err) => logger.error({ err }, 'Failed to send staff assignment SMS')),
	]);
}

/** Tells a Staff member that a Task is theirs. */
export async function notifyTask(
	person: StaffMember,
	task: { eventId: string; title: string; dueDate: Date | null }
): Promise<void> {
	const { firstName, lastName, email, phone } = person;
	const { timeZone, ...event } = await loadEvent(task.eventId);
	const message = {
		firstName,
		event,
		taskTitle: task.title,
		deadline: task.dueDate && formatSeatingDateTime(task.dueDate, timeZone, 'fr'),
	};

	await Promise.all([
		import('./email')
			.then(({ sendTaskAssignmentEmail }) => sendTaskAssignmentEmail({ ...message, lastName, email }))
			.catch((err) => logger.error({ err }, 'Failed to send task assignment email')),
		phone &&
			import('./sms')
				.then(({ sendTaskAssignmentSMS }) => sendTaskAssignmentSMS({ ...message, phone }))
				.catch((err) => logger.error({ err }, 'Failed to send task assignment SMS')),
	]);
}

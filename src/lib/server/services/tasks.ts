import { db } from '../db';
import { tasks, users, events } from '../db/schema';
import { eq, and, desc, sql, count } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';

export type TaskStatus = 'pending' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface CreateTaskInput {
	eventId: string;
	assignedTo?: string | null;
	createdBy: string;
	title: string;
	description?: string | null;
	dueDate?: Date | null;
	priority?: TaskPriority;
}

export interface TaskWithUser {
	id: string;
	eventId: string;
	assignedTo: string | null;
	createdBy: string;
	title: string;
	description: string | null;
	dueDate: Date | null;
	status: TaskStatus;
	priority: TaskPriority;
	createdAt: Date;
	updatedAt: Date;
	assignedToUser: {
		id: string;
		email: string;
		role: string;
		firstName: string;
		lastName: string;
		phone: string | null;
	} | null;
}

export interface TaskWithEvent {
	id: string;
	eventId: string;
	assignedTo: string | null;
	createdBy: string;
	title: string;
	description: string | null;
	dueDate: Date | null;
	status: TaskStatus;
	priority: TaskPriority;
	createdAt: Date;
	updatedAt: Date;
	// Missing on an Event published unfinished (ADR 0008).
	event: {
		id: string;
		titleEn: string | null;
		titleFr: string | null;
	};
}

/**
 * Create a new task
 */
export async function createTask(data: CreateTaskInput): Promise<TaskWithUser> {
	try {
		const [task] = await db
			.insert(tasks)
			.values({
				eventId: data.eventId,
				assignedTo: data.assignedTo || null,
				createdBy: data.createdBy,
				title: data.title,
				description: data.description || null,
				dueDate: data.dueDate || null,
				priority: data.priority || 'medium',
			})
			.returning();

		if (!task) {
			throw new Error('Failed to create task');
		}

		// Fetch the full record with assigned user
		const fullTask = await getTaskById(task.id);

		if (!fullTask) {
			throw new Error('Failed to retrieve created task');
		}

		logger.info(`Created task ${task.id} for event ${data.eventId}`);

		// Notify the assigned staff member, if any (non-blocking — must not fail task creation)
		if (fullTask.assignedToUser) {
			notifyStaffOfTaskAssignment(fullTask.assignedToUser, fullTask.eventId, fullTask.title, fullTask.dueDate).catch((err) => {
				logger.error({ err }, 'Failed to send task assignment notification');
			});
		}

		return fullTask;
	} catch (error) {
		const cause = error instanceof Error ? (error as any).cause : undefined;
		logger.error({ err: error, cause: cause?.message ?? cause }, 'Failed to create task');
		throw error;
	}
}

/**
 * Update a task
 */
export async function updateTask(id: string, data: Partial<CreateTaskInput & { status: TaskStatus }>): Promise<TaskWithUser> {
	try {
		const { createdBy: _omit, ...fields } = data;
		const updateData: Partial<CreateTaskInput & { status: TaskStatus; updatedAt: Date }> = {
			...fields,
			updatedAt: new Date(),
		};

		const [task] = await db
			.update(tasks)
			.set(updateData)
			.where(eq(tasks.id, id))
			.returning();

		if (!task) {
			throw new Error('Task not found');
		}

		// Fetch the full record with assigned user
		const fullTask = await getTaskById(id);

		if (!fullTask) {
			throw new Error('Failed to retrieve updated task');
		}

		logger.info(`Updated task ${id}`);
		return fullTask;
	} catch (error) {
		logger.error({ err: error }, 'Failed to update task');
		throw error;
	}
}

/**
 * Delete a task
 */
export async function deleteTask(id: string): Promise<void> {
	try {
		await db.delete(tasks).where(eq(tasks.id, id));
		logger.info(`Deleted task ${id}`);
	} catch (error) {
		logger.error({ err: error }, 'Failed to delete task');
		throw error;
	}
}

/**
 * Get a task by ID with assigned user
 */
async function getTaskById(id: string): Promise<TaskWithUser | null> {
	try {
		const task = await db.query.tasks.findFirst({
			where: eq(tasks.id, id),
			with: {
				assignedTo: true,
			},
		});

		if (!task) {
			return null;
		}

		return {
			...task,
			assignedToUser: task.assignedTo ? {
				id: task.assignedTo.id,
				email: task.assignedTo.email,
				role: task.assignedTo.role,
				firstName: task.assignedTo.firstName,
				lastName: task.assignedTo.lastName,
				phone: task.assignedTo.phone,
			} : null,
		};
	} catch (error) {
		logger.error({ err: error }, 'Failed to get task by ID');
		throw error;
	}
}

/**
 * Get all tasks for an event
 */
export async function getTasksForEvent(eventId: string): Promise<TaskWithUser[]> {
	try {
		const tasksData = await db.query.tasks.findMany({
			where: eq(tasks.eventId, eventId),
			with: {
				assignedTo: true,
			},
			orderBy: [desc(tasks.createdAt)],
		});

		return tasksData.map(task => ({
			...task,
			assignedToUser: task.assignedTo ? {
				id: task.assignedTo.id,
				email: task.assignedTo.email,
				role: task.assignedTo.role,
				firstName: task.assignedTo.firstName,
				lastName: task.assignedTo.lastName,
				phone: task.assignedTo.phone,
			} : null,
		}));
	} catch (error) {
		logger.error({ err: error }, 'Failed to get tasks for event');
		throw error;
	}
}

/**
 * Get all tasks for a user
 */
export async function getTasksForUser(userId: string): Promise<TaskWithEvent[]> {
	try {
		const tasksData = await db.query.tasks.findMany({
			where: eq(tasks.assignedTo, userId),
			// Explicit columns: the Staff portal never reads Internal Notes
			// (issue 039).
			with: {
				event: {
					columns: { id: true, titleEn: true, titleFr: true },
				},
			},
			orderBy: [desc(tasks.createdAt)],
		});

		return tasksData.map(task => ({
			...task,
			event: {
				id: task.event.id,
				titleEn: task.event.titleEn,
				titleFr: task.event.titleFr,
			},
		}));
	} catch (error) {
		logger.error({ err: error }, 'Failed to get tasks for user');
		throw error;
	}
}

/**
 * Update task status
 */
export async function updateTaskStatus(id: string, status: TaskStatus): Promise<TaskWithUser> {
	return updateTask(id, { status });
}

/**
 * Get task summary for an event
 */
export async function getTaskSummary(eventId: string): Promise<{
	total: number;
	pending: number;
	inProgress: number;
	done: number;
}> {
	try {
		const rows = await db
			.select({
				status: tasks.status,
				count: count(),
			})
			.from(tasks)
			.where(eq(tasks.eventId, eventId))
			.groupBy(tasks.status);

		const summary = { total: 0, pending: 0, inProgress: 0, done: 0 };
		for (const row of rows) {
			const n = Number(row.count);
			summary.total += n;
			if (row.status === 'pending') summary.pending = n;
			else if (row.status === 'in_progress') summary.inProgress = n;
			else if (row.status === 'done') summary.done = n;
		}

		return summary;
	} catch (error) {
		logger.error({ err: error }, 'Failed to get task summary');
		throw error;
	}
}

/**
 * Notify a staff member that they've been given a new task.
 * Always sends email; sends SMS too if the staff member has a phone on file.
 * Non-fatal by design — callers should catch and log, never let this block task creation.
 */
async function notifyStaffOfTaskAssignment(
	assignedToUser: { email: string; firstName: string; lastName: string; phone: string | null },
	eventId: string,
	taskTitle: string,
	dueDate: Date | null
): Promise<void> {
	const [event] = await db
		.select({ titleEn: events.titleEn })
		.from(events)
		.where(eq(events.id, eventId))
		.limit(1);

	const eventTitle = event?.titleEn ?? 'an event';

	const { sendTaskAssignmentEmail } = await import('./email');
	const emailPromise = sendTaskAssignmentEmail({
		firstName: assignedToUser.firstName,
		lastName: assignedToUser.lastName,
		email: assignedToUser.email,
		taskTitle,
		eventTitle,
		dueDate,
	}).catch((err) => logger.error({ err }, 'Failed to send task assignment email'));

	const smsPromise = assignedToUser.phone
		? import('./sms')
				.then(({ sendTaskAssignmentSMS }) =>
					sendTaskAssignmentSMS({
						phone: assignedToUser.phone as string,
						firstName: assignedToUser.firstName,
						taskTitle,
						eventTitle,
						dueDate,
					})
				)
				.catch((err) => logger.error({ err }, 'Failed to send task assignment SMS'))
		: Promise.resolve();

	await Promise.all([emailPromise, smsPromise]);
}

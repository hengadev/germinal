import { db } from '../db';
import { tasks, users } from '../db/schema';
import { eq, and, asc, desc, sql, count } from 'drizzle-orm';
import { logger } from '#lib/server/logger.ts';
import { notifyTask } from './staff-notifications';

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
 * Tells the person of a task that it is theirs, unless the Admin chose to say
 * nothing. Non-blocking: a message that fails never undoes the work.
 */
function tellPerson(task: TaskWithUser, notify: boolean) {
	if (!notify || !task.assignedToUser) return;
	notifyTask(task.assignedToUser, task).catch((err) => {
		logger.error({ err }, 'Failed to send task assignment notification');
	});
}

/**
 * Create a new task
 */
export async function createTask(data: CreateTaskInput, { notify = true }: { notify?: boolean } = {}): Promise<TaskWithUser> {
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

		tellPerson(fullTask, notify);

		return fullTask;
	} catch (error) {
		const cause = error instanceof Error ? (error as any).cause : undefined;
		logger.error({ err: error, cause: cause?.message ?? cause }, 'Failed to create task');
		throw error;
	}
}

/**
 * Update a task. Someone who did not have it before is told, as for a new
 * one; no other change sends a message.
 */
export async function updateTask(
	id: string,
	data: Partial<CreateTaskInput & { status: TaskStatus }>,
	{ notify = true }: { notify?: boolean } = {}
): Promise<TaskWithUser> {
	try {
		const { createdBy: _omit, ...fields } = data;
		const updateData: Partial<CreateTaskInput & { status: TaskStatus; updatedAt: Date }> = {
			...fields,
			updatedAt: new Date(),
		};

		// Under a lock: two saves at once must not both find someone new.
		const hadIt = await db.transaction(async (tx) => {
			const [before] = await tx.select({ assignedTo: tasks.assignedTo }).from(tasks).where(eq(tasks.id, id)).for('update');
			if (!before) {
				throw new Error('Task not found');
			}
			await tx.update(tasks).set(updateData).where(eq(tasks.id, id));
			return before.assignedTo;
		});

		// Fetch the full record with assigned user
		const fullTask = await getTaskById(id);

		if (!fullTask) {
			throw new Error('Failed to retrieve updated task');
		}

		logger.info(`Updated task ${id}`);

		if (fullTask.assignedTo !== hadIt) tellPerson(fullTask, notify);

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

/** What is read of someone who has a task: never their password, nor what resets it. */
const PERSON = {
	columns: { id: true, email: true, role: true, firstName: true, lastName: true, phone: true },
} as const;

/**
 * The id of a task's person, and the person beside it. Read together, the
 * person takes the place of the id: the relation has the name of the column.
 */
function withPerson({
	assignedTo: person,
	...task
}: Omit<TaskWithUser, 'assignedTo' | 'assignedToUser'> & { assignedTo: TaskWithUser['assignedToUser'] }): TaskWithUser {
	return { ...task, assignedTo: person?.id ?? null, assignedToUser: person };
}

/**
 * Get a task by ID with assigned user
 */
async function getTaskById(id: string): Promise<TaskWithUser | null> {
	try {
		const task = await db.query.tasks.findFirst({
			where: eq(tasks.id, id),
			with: {
				assignedTo: PERSON,
			},
		});

		return task ? withPerson(task) : null;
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
				assignedTo: PERSON,
			},
			orderBy: [desc(tasks.createdAt)],
		});

		return tasksData.map(withPerson);
	} catch (error) {
		logger.error({ err: error }, 'Failed to get tasks for event');
		throw error;
	}
}

/**
 * A person's tasks, the most urgent first: the earliest deadline, those without one last,
 * those that are done after all the others.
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
			orderBy: [
				sql`${tasks.status} = 'done'`,
				// PostgreSQL puts the missing deadlines last, and `high` after `low`.
				asc(tasks.dueDate),
				desc(tasks.priority),
				asc(tasks.createdAt),
			],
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

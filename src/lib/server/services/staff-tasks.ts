/**
 * Mes tâches (issue 030): every Task assigned to the signed-in person,
 * grouped by Event for the `/staff/taches` page, and the one status
 * change it offers. The Tasks permission is resolved per Event on the
 * server, never trusted from the client.
 */
import { and, count, eq, ne } from 'drizzle-orm';
import { db } from '../db';
import { tasks as taskTable } from '../db/schema';
import { activeDay } from '#lib/staff/access.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import { logger } from '#lib/server/logger.ts';
import {
	getStaffEventAccess,
	listStaffEventsWithPermission,
	type StaffEventListItem,
	type StaffPortalEvent,
} from './staff-portal';
import { getTasksForUser, type TaskStatus, type TaskWithEvent } from './tasks';

export interface TaskGroup {
	event: StaffPortalEvent;
	tasks: TaskWithEvent[];
}

/**
 * The user's Tasks grouped by Event: the Event whose Day is under way
 * first, then the remaining Events in list order (upcoming by date, then
 * past). Only Events where the user holds the Tasks permission and has at
 * least one Task there.
 */
export async function getTaskGroupsForUser(user: { id: string; role: string }): Promise<TaskGroup[]> {
	const [tasks, allowed] = await Promise.all([
		getTasksForUser(user.id),
		listStaffEventsWithPermission(user, 'tasks'),
	]);

	const byEvent = new Map<string, TaskWithEvent[]>();
	for (const task of tasks) {
		const list = byEvent.get(task.event.id) ?? [];
		list.push(task);
		byEvent.set(task.event.id, list);
	}

	// The list is upcoming-then-past; Events with a Day under way jump the queue.
	const now = new Date();
	const underWay = (item: StaffEventListItem) =>
		activeDay(item.days, item.event.timeZone, now) !== null;
	const active = allowed.filter(underWay);
	const rest = allowed.filter((item) => !underWay(item));

	return [...active, ...rest]
		.map((item) => ({ event: item.event, tasks: byEvent.get(item.event.id) ?? [] }))
		.filter((group) => group.tasks.length > 0);
}

/** How many of the person's Tasks at an Event are not finished. */
export async function countOpenTasks(userId: string, eventId: string): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(taskTable)
		.where(and(eq(taskTable.assignedTo, userId), eq(taskTable.eventId, eventId), ne(taskTable.status, 'done')));
	return Number(row.n);
}

type Refusal = { ok: false; status: number; error: string };

/** What takes back « Terminée »: the status before it, and when it was written. */
export interface TaskUndo {
	taskId: string;
	status: TaskStatus;
	stamp: string;
}

export type UserTaskUpdate = { ok: true; undo: TaskUndo | null } | Refusal;

/** The person's own Task, at an Event where they still hold the Tasks permission. */
async function ownTask(
	user: { id: string; role: string },
	taskId: string
): Promise<{ ok: true; task: TaskWithEvent } | Refusal> {
	const task = (await getTasksForUser(user.id)).find((t) => t.id === taskId);
	if (!task) return { ok: false, status: 404, error: 'Tâche introuvable.' };

	const access = await getStaffEventAccess(user, task.event.id);
	if (!access.can('tasks')) {
		return {
			ok: false,
			status: 403,
			error: "Vous n'avez pas la permission Tâches sur cet événement.",
		};
	}
	return { ok: true, task };
}

/**
 * Change the status of one of the user's own Tasks. The Task must be
 * assigned to them and they must still hold the Tasks permission at its
 * Event.
 */
export async function updateUserTaskStatus(
	user: { id: string; role: string },
	taskId: string,
	status: TaskStatus
): Promise<UserTaskUpdate> {
	const own = await ownTask(user, taskId);
	if (!own.ok) return own;

	const now = new Date();
	// Locked, so that the status to go back to is the one this change replaces.
	const before = await db.transaction(async (tx) => {
		const [row] = await tx
			.select({ status: taskTable.status })
			.from(taskTable)
			.where(and(eq(taskTable.id, taskId), eq(taskTable.assignedTo, user.id)))
			.for('update');
		if (!row) return null;
		await tx.update(taskTable).set({ status, updatedAt: now }).where(eq(taskTable.id, taskId));
		return row.status as TaskStatus;
	});
	if (before === null) return { ok: false, status: 404, error: 'Tâche introuvable.' };
	logger.info(`Updated task ${taskId}`);

	const finished = status === 'done' && before !== 'done';
	return { ok: true, undo: finished ? { taskId, status: before, stamp: now.toISOString() } : null };
}

const CHANGED_MEANWHILE: Refusal = {
	ok: false,
	status: 409,
	error: 'La tâche a été modifiée entre-temps : rien n’a été annulé.',
};

/**
 * Take back « Terminée », unless anything was written to the Task since: a colleague's
 * change is never written over.
 */
export async function undoUserTaskStatus(
	user: { id: string; role: string },
	undo: TaskUndo
): Promise<{ ok: true } | Refusal> {
	if (!isUuid(undo.taskId)) return CHANGED_MEANWHILE;
	const own = await ownTask(user, undo.taskId);
	// Given to someone else, or deleted: that is a change too.
	if (!own.ok) return own.status === 404 ? CHANGED_MEANWHILE : own;
	// Already where it was: asked twice, the first answer having been lost.
	if (own.task.status === undo.status) return { ok: true };

	const written = await db
		.update(taskTable)
		.set({ status: undo.status, updatedAt: new Date() })
		.where(
			and(
				eq(taskTable.id, undo.taskId),
				eq(taskTable.assignedTo, user.id),
				eq(taskTable.status, 'done'),
				eq(taskTable.updatedAt, new Date(undo.stamp))
			)
		)
		.returning({ id: taskTable.id });
	return written.length ? { ok: true } : CHANGED_MEANWHILE;
}

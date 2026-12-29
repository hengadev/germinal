// @vitest-environment node
/**
 * Issue 030 — Mes tâches: getTaskGroupsForUser groups the user's Tasks by
 * Event with the Day under way first, then upcoming, then past; and
 * updateUserTaskStatus refuses a Task assigned to someone else.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventDays, eventStaff, staffRoles, tasks, users } from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
}));

beforeEach(async () => {
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';

async function seed() {
	const run = crypto.randomUUID();
	const mkEvent = async (titleFr: string, start: string) => {
		const [event] = await testDb
			.insert(events)
			.values({
				titleEn: titleFr,
				titleFr,
				startDate: new Date(start),
				visibility: 'public',
				timeZone: ZONE,
			})
			.returning();
		return event;
	};
	const past = await mkEvent('Dîner passé', '2000-07-01T19:00:00Z');
	const future = await mkEvent('Dîner à venir', '2099-06-01T19:00:00Z');
	const underWay = await mkEvent('Dîner en cours', '2098-06-01T19:00:00Z');
	await testDb
		.insert(eventDays)
		.values({ eventId: underWay.id, date: dayOf(new Date(), ZONE) });

	const [staffUser] = await testDb
		.insert(users)
		.values({ email: `staff-${run}@example.com`, firstName: 'S', lastName: 'Taff', passwordHash: 'x', role: 'staff' })
		.returning();
	const [otherStaff] = await testDb
		.insert(users)
		.values({ email: `other-${run}@example.com`, firstName: 'O', lastName: 'Ther', passwordHash: 'x', role: 'staff' })
		.returning();

	const [role] = await testDb
		.select({ id: staffRoles.id })
		.from(staffRoles)
		.where(eq(staffRoles.name, 'Bar')); // permissions: ['tasks']
	if (!role) throw new Error('Missing seeded role Bar');
	for (const event of [past, future, underWay]) {
		await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: role.id });
	}

	const mkTask = (eventId: string, title: string, assignedTo: string) =>
		testDb.insert(tasks).values({ eventId, assignedTo, createdBy: staffUser.id, title }).returning();

	await mkTask(past.id, 'Trier le stock', staffUser.id);
	await mkTask(future.id, 'Préparer la salle', staffUser.id);
	const [ownUnderWayTask] = await mkTask(underWay.id, 'Ouvrir les portes', staffUser.id);
	const [foreignTask] = await mkTask(future.id, 'Tâche d’un autre', otherStaff.id);

	return { staffUser, otherStaff, ownUnderWayTask, foreignTask };
}

describe('mes tâches', () => {
	it('groups the user’s Tasks by Event, Day under way first, then upcoming, then past', async () => {
		const { staffUser } = await seed();
		const svc = await import('../../src/lib/server/services/staff-tasks');

		const groups = await svc.getTaskGroupsForUser(staffUser);
		expect(groups.map((g) => g.event.titleFr)).toEqual(['Dîner en cours', 'Dîner à venir', 'Dîner passé']);
		expect(groups.map((g) => g.tasks.map((t) => t.title))).toEqual([
			['Ouvrir les portes'],
			['Préparer la salle'],
			['Trier le stock'],
		]);
	});

	it('updates one of the user’s own Tasks', async () => {
		const { staffUser, ownUnderWayTask } = await seed();
		const svc = await import('../../src/lib/server/services/staff-tasks');

		const result = await svc.updateUserTaskStatus(staffUser, ownUnderWayTask.id, 'done');
		expect(result).toMatchObject({ ok: true });
		const [row] = await testDb.select().from(tasks).where(eq(tasks.id, ownUnderWayTask.id));
		expect(row.status).toBe('done');
	});

	it('refuses a Task assigned to someone else', async () => {
		const { staffUser, foreignTask } = await seed();
		const svc = await import('../../src/lib/server/services/staff-tasks');

		const result = await svc.updateUserTaskStatus(staffUser, foreignTask.id, 'done');
		expect(result).toEqual({ ok: false, status: 404, error: 'Tâche introuvable.' });
	});
});

describe('the order of a person’s Tasks', () => {
	it('puts the earliest deadline first, those without one last, and the finished ones after all', async () => {
		const { staffUser, ownUnderWayTask } = await seed();
		const eventId = ownUnderWayTask.eventId;
		const add = (title: string, more: Partial<typeof tasks.$inferInsert>) =>
			testDb.insert(tasks).values({ eventId, assignedTo: staffUser.id, createdBy: staffUser.id, title, ...more });
		await add('Finie, la plus ancienne', { status: 'done', dueDate: new Date('2026-12-01T10:00:00Z') });
		await add('Demain', { dueDate: new Date('2026-12-26T10:00:00Z'), priority: 'high' });
		await add('Sans échéance, haute', { priority: 'high' });
		await add('En retard', { dueDate: new Date('2026-12-24T17:00:00Z'), priority: 'low' });
		await add('Demain, en cours, basse', { dueDate: new Date('2026-12-26T10:00:00Z'), priority: 'low', status: 'in_progress' });
		const svc = await import('../../src/lib/server/services/staff-tasks');

		const [group] = await svc.getTaskGroupsForUser(staffUser);

		expect(group.tasks.map((t) => t.title)).toEqual([
			'En retard',
			'Demain',
			'Demain, en cours, basse',
			'Sans échéance, haute',
			// The task of the seed: no deadline, an ordinary priority.
			'Ouvrir les portes',
			'Finie, la plus ancienne',
		]);
	});

	it('counts what is left to do at an Event, for that person only', async () => {
		const { staffUser, otherStaff, ownUnderWayTask } = await seed();
		const eventId = ownUnderWayTask.eventId;
		const add = (assignedTo: string, status: 'pending' | 'in_progress' | 'done') =>
			testDb.insert(tasks).values({ eventId, assignedTo, createdBy: staffUser.id, title: status, status });
		await add(staffUser.id, 'in_progress');
		await add(staffUser.id, 'done');
		await add(otherStaff.id, 'pending');
		const svc = await import('../../src/lib/server/services/staff-tasks');

		expect(await svc.countOpenTasks(staffUser.id, eventId)).toBe(2);
	});
});

describe('« Annuler » on a finished Task', () => {
	/** « Terminée » on a task that was under way, as the page sends it. */
	async function finish() {
		const seeded = await seed();
		const id = seeded.ownUnderWayTask.id;
		await testDb.update(tasks).set({ status: 'in_progress' }).where(eq(tasks.id, id));
		const svc = await import('../../src/lib/server/services/staff-tasks');
		const result = await svc.updateUserTaskStatus(seeded.staffUser, id, 'done');
		if (!result.ok || !result.undo) throw new Error('Nothing to take back');
		// A colleague's change is told by its hour, in milliseconds: never in the same one here.
		await new Promise((resolve) => setTimeout(resolve, 2));
		const row = async () => (await testDb.select().from(tasks).where(eq(tasks.id, id)))[0];
		return { ...seeded, id, svc, undo: result.undo, row };
	}

	it('puts it back where it was', async () => {
		const { staffUser, svc, undo, row } = await finish();
		expect(undo.status).toBe('in_progress');

		expect(await svc.undoUserTaskStatus(staffUser, undo)).toEqual({ ok: true });
		expect((await row()).status).toBe('in_progress');
		// Asked again because the first answer was lost: nothing more to say.
		expect(await svc.undoUserTaskStatus(staffUser, undo)).toEqual({ ok: true });
	});

	it('offers nothing to take back for any other change', async () => {
		const { staffUser, id, svc } = await finish();
		expect(await svc.updateUserTaskStatus(staffUser, id, 'done')).toEqual({ ok: true, undo: null });
		expect(await svc.updateUserTaskStatus(staffUser, id, 'pending')).toEqual({ ok: true, undo: null });
	});

	it('never writes over what a colleague changed in the meantime', async () => {
		const { staffUser, id, svc, undo, row } = await finish();
		const { updateTask } = await import('../../src/lib/server/services/tasks');
		await updateTask(id, { title: 'Ouvrir les deux portes' });

		expect(await svc.undoUserTaskStatus(staffUser, undo)).toMatchObject({ ok: false, status: 409 });
		expect(await row()).toMatchObject({ status: 'done', title: 'Ouvrir les deux portes' });
	});

	it('leaves a Task that has been given to someone else', async () => {
		const { staffUser, otherStaff, id, svc, undo, row } = await finish();
		await testDb.update(tasks).set({ assignedTo: otherStaff.id }).where(eq(tasks.id, id));

		expect(await svc.undoUserTaskStatus(staffUser, undo)).toMatchObject({ ok: false, status: 409 });
		expect((await row()).status).toBe('done');
	});

	it('asks for the Tasks permission again', async () => {
		const { staffUser, svc, undo, row } = await finish();
		await testDb.update(eventStaff).set({ withdrawnPermissions: ['tasks'] }).where(eq(eventStaff.userId, staffUser.id));

		expect(await svc.undoUserTaskStatus(staffUser, undo)).toMatchObject({ ok: false, status: 403 });
		expect((await row()).status).toBe('done');
	});
});

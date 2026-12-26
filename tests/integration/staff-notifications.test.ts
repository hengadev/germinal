// @vitest-environment node
/**
 * What a Staff member is told about their work: a new Assignment, a Task that
 * becomes theirs. By email, and by SMS too when they have a phone on file. In
 * French, with the Event named as in the Staff app, and a link that opens it
 * there. Nothing, when the Admin chose to say nothing.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { eventDays, events, eventStaff, staffRoles, tasks, users } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'https://germinalstudio.co' },
	isBrevoConfigured: () => true,
}));

vi.mock('../../src/lib/server/logger', () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const queueEmail = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/server/jobs/process-email-queue', () => ({ queueEmail }));

import { logger } from '../../src/lib/server/logger';

const STAFF_APP = 'https://staff.germinalstudio.co/staff';

beforeEach(async () => {
	vi.clearAllMocks();
	queueEmail.mockResolvedValue(undefined);
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

async function seedEvent(values: Partial<typeof events.$inferInsert>, days: string[] = []) {
	const [event] = await testDb.insert(events).values(values).returning();
	if (days.length) await testDb.insert(eventDays).values(days.map((date) => ({ eventId: event.id, date })));
	return event;
}

async function seedPerson(phone: string | null = '+33612345678') {
	const [person] = await testDb
		.insert(users)
		.values({ email: `theo-${crypto.randomUUID()}@example.com`, firstName: 'Théo', lastName: 'Bar', phone, passwordHash: 'x', role: 'staff' })
		.returning();
	return person;
}

async function barId() {
	const [bar] = await testDb.select({ id: staffRoles.id }).from(staffRoles).where(eq(staffRoles.name, 'Bar'));
	return bar.id;
}

async function assign(eventId: string, userId: string) {
	const { assignStaff } = await import('../../src/lib/server/services/event-staff');
	return assignStaff(eventId, userId, await barId());
}

type NewTask = { title: string; dueDate?: Date };

async function giveTask(eventId: string, userId: string | null, task: NewTask, options?: { notify: boolean }) {
	const { createTask } = await import('../../src/lib/server/services/tasks');
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Min', passwordHash: 'x', role: 'admin' })
		.returning();
	return createTask({ eventId, assignedTo: userId, createdBy: admin.id, ...task }, options);
}

/** A Task that someone already has: they were not told, so that the next message is the first. */
const taskOf = (eventId: string, userId: string | null, task: NewTask = { title: 'Dresser les tables' }) =>
	giveTask(eventId, userId, task, { notify: false });

async function change(taskId: string, data: { assignedTo?: string | null; title?: string; dueDate?: Date | null }) {
	const { updateTask } = await import('../../src/lib/server/services/tasks');
	return updateTask(taskId, data);
}

/** Every address in a message, once each. */
const links = (message: string) => [...new Set(message.match(/https?:\/\/[^\s"<]+/g))];

/** Twilio is not configured in tests: sendSMS logs the message instead. */
const texts = () =>
	vi.mocked(logger.info).mock.calls.flatMap(([details]) => (details as unknown as { message?: string }).message ?? []);

/** The email and the text that a change sends, once both have left: they do not hold it back. */
async function received(): Promise<{ email: { recipient: string; subject: string; textBody: string; htmlBody: string }; sms: string }> {
	await vi.waitFor(() => {
		expect(queueEmail).toHaveBeenCalledOnce();
		expect(texts()).toHaveLength(1);
	});
	return { email: queueEmail.mock.calls[0][0], sms: texts()[0] };
}

const winterTable = { titleFr: "Table d'hiver", titleEn: 'Winter Table', timeZone: 'Europe/Paris' };

describe('someone who joins the team of an Event', () => {
	it('learns which one, when and in what role, and can open it', async () => {
		const event = await seedEvent(winterTable, ['2026-12-26', '2026-12-25']);
		await assign(event.id, (await seedPerson()).id);
		const { email, sms } = await received();

		expect(email.subject).toBe("Vous êtes dans l’équipe : Table d'hiver");
		expect(email.htmlBody).toContain('<html lang="fr">');
		expect(email.textBody).toContain("Table d'hiver\n25–26 décembre 2026");
		expect(sms).toContain("Table d'hiver, 25-26 décembre 2026");
		expect(sms).toMatch(/^Germinal : bonjour Théo, vous travaillez sur cet événement\./);
		expect(email.textBody).toContain('Bonjour Théo,');
		expect(email.textBody).toContain('Votre rôle : Bar');
		expect(sms).toContain('Poste : Bar');
		for (const message of [email.textBody, email.htmlBody, sms]) {
			expect(links(message)).toEqual([`${STAFF_APP}/events/${event.id}`]);
		}
	});

	it('reads the English title when it is the only one, and no date when there is none', async () => {
		const event = await seedEvent({ titleEn: 'Spring' });
		await assign(event.id, (await seedPerson()).id);
		const { email, sms } = await received();

		expect(email.subject).toBe('Vous êtes dans l’équipe : Spring');
		expect(email.textBody).toMatch(/^Spring\n\nBonjour/);
		expect(sms).toContain('Spring\nPoste : Bar');
	});

	it.each([
		['no phone number', null],
		['a landline, which receives no text', '01 42 68 53 00'],
	])('gets the email alone with %s', async (_what, phone) => {
		const event = await seedEvent(winterTable);
		await assign(event.id, (await seedPerson(phone)).id);

		await vi.waitFor(() => expect(queueEmail).toHaveBeenCalledOnce());
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(texts()).toEqual([]);
		expect(logger.error).not.toHaveBeenCalled();
	});

	it('is on the team, and gets the text, even when the email fails', async () => {
		queueEmail.mockRejectedValueOnce(new Error('queue down'));
		const event = await seedEvent(winterTable);
		const person = await seedPerson();
		await assign(event.id, person.id);
		await received();

		expect(await testDb.select().from(eventStaff).where(eq(eventStaff.userId, person.id))).toHaveLength(1);
	});
});

describe('someone who is given a Task', () => {
	it('learns what to do, for which Event, by when on its clock, and can open their Tasks', async () => {
		const event = await seedEvent({ ...winterTable, timeZone: 'Asia/Tokyo' }, ['2026-12-25']);
		await giveTask(event.id, (await seedPerson()).id, {
			title: 'Mettre les vins au frais',
			dueDate: new Date('2026-12-25T13:00:00Z'),
		});
		const { email, sms } = await received();

		expect(email.subject).toBe('Nouvelle tâche : Mettre les vins au frais');
		expect(email.htmlBody).toContain('<html lang="fr">');
		expect(email.textBody).toContain("Table d'hiver, 25 décembre 2026");
		expect(email.textBody).toContain('Mettre les vins au frais\nÀ faire pour le vendredi 25 décembre 2026 à 22:00');
		expect(sms).toMatch(/^Germinal : bonjour Théo, à faire pour Table d'hiver :/);
		expect(sms).toContain('Mettre les vins au frais\nPour le vendredi 25 décembre 2026 à 22:00');
		for (const message of [email.textBody, email.htmlBody, sms]) {
			expect(links(message)).toEqual([`${STAFF_APP}/taches`]);
		}
	});

	it('reads no deadline when there is none, and a title as text, never as HTML', async () => {
		const event = await seedEvent(winterTable);
		await giveTask(event.id, (await seedPerson()).id, { title: 'Peser <b>5 kg</b>' });
		const { email, sms } = await received();

		for (const message of [email.textBody, email.htmlBody, sms]) expect(message).not.toMatch(/pour le /i);
		expect(email.htmlBody).toContain('Peser &lt;b&gt;5 kg&lt;/b&gt;');
	});

	it('is told of one that someone else had, as of a new one', async () => {
		const event = await seedEvent(winterTable);
		const [before, now] = [await seedPerson(), await seedPerson()];
		const task = await taskOf(event.id, before.id, { title: 'Dresser les tables', dueDate: new Date('2026-12-25T16:00:00Z') });
		await change(task.id, { assignedTo: now.id });
		const { email, sms } = await received();

		expect(email.recipient).toBe(now.email);
		expect(email.subject).toBe('Nouvelle tâche : Dresser les tables');
		expect(email.textBody).toContain('À faire pour le vendredi 25 décembre 2026 à 17:00');
		expect(sms).toContain('Pour le vendredi 25 décembre 2026 à 17:00');
	});

	it('hears nothing of a change to a Task they have, nor of its loss', async () => {
		const { updateTaskStatus } = await import('../../src/lib/server/services/tasks');
		const event = await seedEvent(winterTable);
		const [before, now] = [await seedPerson(), await seedPerson()];
		const task = await taskOf(event.id, before.id);

		await change(task.id, { assignedTo: before.id, title: 'Dresser douze tables', dueDate: new Date('2026-12-25T16:00:00Z') });
		await updateTaskStatus(task.id, 'in_progress');
		await change(task.id, { assignedTo: null });
		// The first message is that of the next person.
		await change(task.id, { assignedTo: now.id });
		expect((await received()).email.recipient).toBe(now.email);
	});

	it('is told once, when it is given to them twice at the same time', async () => {
		const event = await seedEvent(winterTable);
		const person = await seedPerson();
		const task = await taskOf(event.id, null);

		let saves: Promise<unknown> | undefined;
		await testDb.transaction(async (tx) => {
			// Both start while the Task is held here, so neither has seen the other.
			await tx.select().from(tasks).where(eq(tasks.id, task.id)).for('update');
			saves = Promise.all([change(task.id, { assignedTo: person.id }), change(task.id, { assignedTo: person.id })]);
			await new Promise((resolve) => setTimeout(resolve, 100));
		});
		await saves;
		await received();
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(queueEmail).toHaveBeenCalledOnce();
		expect(texts()).toHaveLength(1);
	});
});

describe('an Admin who chooses to say nothing', () => {
	type Handler = (event: any) => Response | Promise<Response>;

	/** What the event editor asks of the server. */
	async function ask(handler: Handler, params: Record<string, string>, body: unknown) {
		const [admin] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Min', passwordHash: 'x', role: 'admin' })
			.returning();
		const request = new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) });
		const response = await handler({ locals: { user: admin }, params, request });
		expect(response.ok).toBe(true);
	}

	it.each<[string, (eventId: string, userId: string, notify?: boolean) => Promise<void>]>([
		[
			'who joins the team',
			async (id, userId, notify) => {
				const { POST } = await import('../../src/routes/api/admin/events/[id]/staff/+server');
				await ask(POST, { id }, { userId, staffRoleId: await barId(), notify });
			},
		],
		[
			'who is given a new Task',
			async (eventId, assignedTo, notify) => {
				const { POST } = await import('../../src/routes/api/admin/tasks/+server');
				await ask(POST, {}, { eventId, assignedTo, title: 'Dresser les tables', notify });
			},
		],
		[
			'who is given the Task of someone else',
			async (eventId, assignedTo, notify) => {
				const { PUT } = await import('../../src/routes/api/admin/tasks/[id]/+server');
				const { id } = await taskOf(eventId, (await seedPerson()).id);
				await ask(PUT, { id }, { assignedTo, notify });
			},
		],
	])('sends nothing to someone %s, and is not silent by mistake', async (_who, give) => {
		const event = await seedEvent(winterTable);
		const [quiet, told] = [await seedPerson(), await seedPerson()];

		await give(event.id, quiet.id, false);
		// Without a choice, the person is told: the first message is theirs.
		await give(event.id, told.id);
		expect((await received()).email.recipient).toBe(told.email);
	});
});

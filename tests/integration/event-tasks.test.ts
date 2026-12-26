// @vitest-environment node
/**
 * The Tasks of an Event as its editor reads and saves them: with the person who
 * has each one, and of that person only what the editor shows.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventStaff, staffRoles, tasks, users } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
	isStripeEnabled: () => false,
}));

const isTwilioEnabled = vi.hoisted(() => vi.fn(() => false));
vi.mock('../../src/lib/server/services/sms', () => ({ isTwilioEnabled }));

vi.mock('../../src/lib/server/logger', () => ({
	logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

const PASSWORD = 'the-password-in-its-scrambled-form';
const RESET = 'the-token-of-a-password-link';

let admin: typeof users.$inferSelect;
let person: typeof users.$inferSelect;
let eventId: string;

beforeEach(async () => {
	await setupTestDatabase();
	const run = crypto.randomUUID();
	[admin, person] = await testDb
		.insert(users)
		.values([
			{ email: `admin-${run}@example.com`, firstName: 'Ada', lastName: 'Min', passwordHash: 'x', role: 'admin' },
			{ email: `ines-${run}@example.com`, firstName: 'Inès', lastName: 'Cuisine', phone: '06 12 34 56 78', role: 'staff', passwordHash: PASSWORD, passwordResetToken: RESET, passwordResetExpires: new Date() },
		])
		.returning();
	const [event] = await testDb.insert(events).values({ titleFr: "Table d'hiver" }).returning();
	eventId = event.id;
	const [kitchen] = await testDb.select().from(staffRoles).where(eq(staffRoles.name, 'Cuisine'));
	await testDb.insert(eventStaff).values({ eventId, userId: person.id, staffRoleId: kitchen.id });
});

afterAll(async () => {
	await closeTestDatabase();
});

type Handler = (event: any) => Response | Promise<Response>;

/** What the server answers to one of the two apps. */
async function ask(handler: Handler, who: typeof users.$inferSelect, params: Record<string, string>, body?: unknown) {
	const request = new Request('http://localhost', body ? { method: 'POST', body: JSON.stringify(body) } : undefined);
	const response = await handler({ locals: { user: who }, params, request });
	expect(response.ok).toBe(true);
	return response.json();
}

async function create(task: { assignedTo?: string; dueDate?: string }) {
	const { POST } = await import('../../src/routes/api/admin/tasks/+server');
	return ask(POST, admin, {}, { eventId, title: 'Imprimer les menus', notify: false, ...task });
}

async function list() {
	const { GET } = await import('../../src/routes/api/admin/events/[id]/tasks/+server');
	return (await ask(GET, admin, { id: eventId })).tasks;
}

/** « Enregistrer » in the editor: every field, as the list gave it, and what was changed. */
async function save(task: Record<string, unknown>, changed: Record<string, unknown> = {}) {
	const { PUT } = await import('../../src/routes/api/admin/tasks/[id]/+server');
	const { title, description, assignedTo, dueDate, priority, status } = { ...task, ...changed };
	return ask(PUT, admin, { id: String(task.id) }, { title, description, assignedTo, dueDate, priority, status, notify: false });
}

const stored = async () => (await testDb.select().from(tasks).where(eq(tasks.eventId, eventId)))[0];

describe('the Tasks of an Event', () => {
	it('come with the person who has them: their name and how to reach them, and nothing else', async () => {
		await create({ assignedTo: person.id });
		const [task] = await list();

		expect(task.assignedTo).toBe(person.id);
		expect(task.assignedToUser).toEqual({
			id: person.id,
			email: person.email,
			role: 'staff',
			firstName: 'Inès',
			lastName: 'Cuisine',
			phone: '06 12 34 56 78',
		});
	});

	it('never carry a password, whoever asks and whatever they do', async () => {
		const { PATCH } = await import('../../src/routes/api/staff/tasks/[id]/status/+server');
		const created = await create({ assignedTo: person.id });
		const answers = [
			created,
			await list(),
			await save(created, { title: 'Imprimer quarante menus' }),
			await ask(PATCH, person, { id: created.id }, { status: 'done' }),
		];

		for (const answer of answers) {
			expect(JSON.stringify(answer)).toContain(person.email);
			expect(JSON.stringify(answer)).not.toContain(PASSWORD);
			expect(JSON.stringify(answer)).not.toContain(RESET);
		}
	});

	it('are saved as they were read, but for what was changed', async () => {
		await create({ assignedTo: person.id, dueDate: '2027-03-20T16:00:00.000Z' });
		const before = await stored();
		const [task] = await list();
		await save(task, { title: 'Imprimer quarante menus' });

		expect(await stored()).toEqual({ ...before, title: 'Imprimer quarante menus', updatedAt: expect.any(Date) });
	});

	it('have no deadline until one is given, and none once it is taken away', async () => {
		await create({});
		await save((await list())[0]);
		expect((await stored()).dueDate).toBeNull();

		await save((await list())[0], { dueDate: '2027-03-20T16:00:00.000Z' });
		expect((await stored()).dueDate).toEqual(new Date('2027-03-20T16:00:00Z'));
		await save((await list())[0], { dueDate: null });
		expect((await stored()).dueDate).toBeNull();
	});

	it('are given in a page that knows whether a text can leave', async () => {
		const { load } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
		const open = async () => (await load({ params: { id: eventId }, locals: { user: admin } } as any)) as any;

		expect((await open()).textMessages).toBe(false);
		isTwilioEnabled.mockReturnValueOnce(true);
		expect((await open()).textMessages).toBe(true);
	});

	it('belong to nobody once nobody is chosen', async () => {
		await create({ assignedTo: person.id });
		await save((await list())[0], { assignedTo: null });

		expect((await list())[0]).toMatchObject({ assignedTo: null, assignedToUser: null });
	});
});

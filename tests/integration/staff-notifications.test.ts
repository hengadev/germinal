// @vitest-environment node
/**
 * What a Staff member is told about their work: a new Assignment, a new Task.
 * By email, and by SMS too when they have a phone on file. In French, with the
 * Event named as in the Staff app, and a link that opens it there.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { eventDays, events, eventStaff, staffRoles, users } from '../../src/lib/server/db/schema';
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

async function assign(eventId: string, userId: string) {
	const { assignStaff } = await import('../../src/lib/server/services/event-staff');
	const [bar] = await testDb.select({ id: staffRoles.id }).from(staffRoles).where(eq(staffRoles.name, 'Bar'));
	return assignStaff(eventId, userId, bar.id);
}

async function giveTask(eventId: string, userId: string, task: { title: string; dueDate?: Date }) {
	const { createTask } = await import('../../src/lib/server/services/tasks');
	await createTask({ eventId, assignedTo: userId, createdBy: userId, ...task });
}

/** Every address in a message, once each. */
const links = (message: string) => [...new Set(message.match(/https?:\/\/[^\s"<]+/g))];

/** Twilio is not configured in tests: sendSMS logs the message instead. */
const texts = () =>
	vi.mocked(logger.info).mock.calls.flatMap(([details]) => (details as unknown as { message?: string }).message ?? []);

/** The email and the text that a change sends, once both have left: they do not hold it back. */
async function received(): Promise<{ email: { subject: string; textBody: string; htmlBody: string }; sms: string }> {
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
});

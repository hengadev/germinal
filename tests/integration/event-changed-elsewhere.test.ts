// @vitest-environment node
/**
 * A published Event open on two screens: a save says which change of the Event its page
 * knows, and goes only if that is still the last one. A Draft is never held back (ADR 0010).
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { events } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

/** An Event last changed at a time that the database keeps to the microsecond, as it does by default. */
async function seed(visibility: 'draft' | 'public' = 'public') {
	const [event] = await testDb
		.insert(events)
		.values({ titleFr: 'Table d’hiver', internalNotes: 'Note', visibility, timeZone: 'Europe/Paris' })
		.returning();
	await testDb.update(events).set({ updatedAt: sql`'2026-01-10 16:00:00.123456+00'::timestamptz` }).where(eq(events.id, event.id));
	return event.id;
}

const stored = async (id: string) => (await testDb.select().from(events).where(eq(events.id, id)))[0];

type Answer = { status?: number; success?: string; changed?: { from: string; to: string }; data?: { outdated?: string; changed?: unknown } };
async function post(id: string, action: string, fields: Record<string, string>, role = 'admin'): Promise<Answer> {
	const { actions } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return (actions as Record<string, (event: unknown) => Promise<Answer>>)[action]({
		request: new Request(`http://x/admin/events/${id}?/${action}`, { method: 'POST', body }),
		params: { id },
		locals: { user: { id: 'admin-1', role } },
	});
}
/** What an editor opened now would send with its saves: the time as the page receives it. */
const opened = async (id: string) => (await stored(id)).updatedAt.toISOString();

describe('saving a published Event open on two screens', () => {
	it('saves when nothing has changed since the page was opened, then once more', async () => {
		const id = await seed();
		const first = await post(id, 'updateEvent', { titleFr: 'Table de printemps', knownChange: await opened(id) });
		expect(first.success).toBeTruthy();
		expect(first.changed?.to).toBe(await opened(id));

		const second = await post(id, 'updateEvent', { titleFr: 'Table d’été', knownChange: first.changed!.to });
		expect(second.success).toBeTruthy();
		expect((await stored(id)).titleFr).toBe('Table d’été');
	});

	it('saves nothing when the Event has changed since, and says when', async () => {
		const id = await seed();
		const page = await opened(id);
		await post(id, 'updateEvent', { titleFr: 'Table de printemps', knownChange: page });
		const changedAt = await opened(id);

		const late = await post(id, 'updateEvent', { titleFr: 'Table d’hiver', internalNotes: 'Autre note', knownChange: page });
		expect(late).toMatchObject({ status: 409, data: { outdated: changedAt } });
		expect(await stored(id)).toMatchObject({ titleFr: 'Table de printemps', internalNotes: 'Note' });
		expect(await opened(id)).toBe(changedAt);
	});

	it('replaces that change once the Admin has said so, but not one that came after the question', async () => {
		const id = await seed();
		const page = await opened(id);
		await post(id, 'updateEvent', { titleFr: 'Table de printemps', knownChange: page });
		const asked = (await post(id, 'updateEvent', { titleFr: 'Table d’hiver', knownChange: page })).data!.outdated!;
		await post(id, 'updateEvent', { titleFr: 'Table d’été', knownChange: asked });

		const again = await post(id, 'updateEvent', { titleFr: 'Table d’hiver', knownChange: asked });
		expect(again.status).toBe(409);
		const anyway = await post(id, 'updateEvent', { titleFr: 'Table d’hiver', knownChange: again.data!.outdated! });
		expect(anyway.success).toBeTruthy();
		expect((await stored(id)).titleFr).toBe('Table d’hiver');
	});

	it('lets one of two saves at the same moment go, and asks the other', async () => {
		const id = await seed();
		const page = await opened(id);
		const titles = ['Table de printemps', 'Table d’été', 'Table d’automne'];
		const answers = await Promise.all(titles.map((titleFr) => post(id, 'updateEvent', { titleFr, knownChange: page })));
		const saved = answers.flatMap((answer, i) => (answer.success ? [titles[i]] : []));
		expect(saved).toHaveLength(1);
		expect(answers.filter((answer) => answer.status === 409)).toHaveLength(2);
		expect((await stored(id)).titleFr).toBe(saved[0]);
	});

	it('holds back a save of the Brief too', async () => {
		const id = await seed();
		const page = await opened(id);
		await post(id, 'saveBrief', { general: 'Portes à 18 h', knownChange: page });
		expect((await post(id, 'saveBrief', { general: '', knownChange: page })).status).toBe(409);
		expect((await stored(id)).staffBrief).toBe('Portes à 18 h');
	});

	it('does not count a refused save as a change', async () => {
		const id = await seed();
		const page = await opened(id);
		const refused = await post(id, 'updateEvent', { timeZone: 'Paris', knownChange: page });
		expect(refused).toMatchObject({ status: 400 });
		expect(refused.data).not.toHaveProperty('changed');
		expect(await opened(id)).toBe(page);
		expect((await post(id, 'updateEvent', { titleFr: 'Table d’été', knownChange: page })).success).toBeTruthy();
	});

	it('keeps as a change what a save had written before it was refused', async () => {
		const { claimEventSave, releaseEventSave } = await import('../../src/lib/server/services/events');
		const id = await seed();
		const known = new Date(await opened(id));
		const claim = await claimEventSave(id, known);
		if (!claim || !('mark' in claim)) throw new Error('not claimed');
		const written = new Date();
		await testDb.update(events).set({ titleFr: 'À moitié', updatedAt: written }).where(eq(events.id, id));
		expect(await releaseEventSave(id, known, claim.mark)).toEqual(written);
		expect(await opened(id)).toBe(written.toISOString());
	});

	it('says what a choice in « Publication » has changed, and never holds it back', async () => {
		const id = await seed();
		const page = await opened(id);
		const choice = await post(id, 'updatePublication', { visibility: 'private' });
		expect(choice.changed).toEqual({ from: page, to: await opened(id) });
	});

	it('leaves Drafts to the last one who saves', async () => {
		const id = await seed('draft');
		const page = await opened(id);
		await post(id, 'updateEvent', { titleFr: 'Table de printemps', knownChange: page });
		expect((await post(id, 'updateEvent', { titleFr: 'Table d’été', knownChange: page })).success).toBeTruthy();
		expect((await stored(id)).titleFr).toBe('Table d’été');

		// Published on another screen, it is a Draft no more: the page that saves by itself is held back.
		await post(id, 'updatePublication', { visibility: 'public' });
		expect((await post(id, 'updateEvent', { titleFr: 'Table d’hiver', knownChange: page })).status).toBe(409);
	});

	it('answers only an Admin', async () => {
		const id = await seed();
		const before = await opened(id);
		await expect(post(id, 'updateEvent', { titleFr: 'Autre', knownChange: before }, 'staff')).rejects.toMatchObject({ status: 403 });
		expect(await opened(id)).toBe(before);
	});
});

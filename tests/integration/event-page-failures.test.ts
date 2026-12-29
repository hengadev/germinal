// @vitest-environment node
//
// The public pages of an Event say « introuvable » only when the Event is not there or not
// public: a failure of ours is thrown as it is, which SvelteKit answers with a 500 and gives to
// `handleError`. Real test database.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { events } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isTwilioEnabled: () => false,
}));
vi.mock('../../src/lib/mock-data', async (importOriginal) => ({
	...((await importOriginal()) as object),
	USE_MOCK_DATA: false,
}));

beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

async function seed(visibility: 'draft' | 'public') {
	const day = new Date(Date.now() + 30 * 24 * 3600 * 1000);
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: day, endDate: day, visibility, timeZone: 'Europe/Paris' })
		.returning();
	return event.id;
}

const ABSENT = '00000000-0000-4000-8000-000000000000';

const pages = {
	'the Event': async (id: string) => {
		const { load } = await import('../../src/routes/(public)/events/[id]/+page.server');
		return load({ params: { id }, locals: { user: null }, setHeaders: vi.fn(), url: new URL(`https://germinalstudio.co/events/${id}`) } as never);
	},
	'the booking of a Seating': async (id: string) => {
		const { load } = await import('../../src/routes/(public)/events/[id]/book/[sessionId]/+page.server');
		return load({ params: { id, sessionId: ABSENT }, locals: { user: null } } as never);
	},
};

describe.each(Object.entries(pages))('the page of %s', (_, open) => {
	it.each(['not-an-id', ABSENT])('says that the Event %s is not there', async (id) => {
		await expect(open(id)).rejects.toMatchObject({ status: 404 });
	});

	it('says the same of a Draft', async () => {
		await expect(open(await seed('draft'))).rejects.toMatchObject({ status: 404 });
	});

	it('does not say it when the database does not answer', async () => {
		const id = await seed('public');
		const silent = new Error('the database does not answer');
		const read = vi.spyOn(testDb.query.events, 'findFirst').mockRejectedValue(silent);
		await expect(open(id)).rejects.toBe(silent);
		read.mockRestore();
	});
});

describe('a failure after the Event was read', () => {
	it.each([
		['the Event', 'findMany' as const],
		['the booking of a Seating', 'findFirst' as const],
	])('is not « introuvable » either, on the page of %s', async (name, method) => {
		const id = await seed('public');
		const silent = new Error('the database does not answer');
		const read = vi.spyOn(testDb.query.eventSessions, method).mockRejectedValue(silent);
		const select = vi.spyOn(testDb, 'select').mockImplementation(() => {
			throw silent;
		});
		await expect(pages[name as keyof typeof pages](id)).rejects.toBe(silent);
		read.mockRestore();
		select.mockRestore();
	});
});

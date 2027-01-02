// @vitest-environment node
/**
 * Issue 085 — a project's tint: the Recap's form saves it with the Event, it
 * reads back, and it clears to null.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

afterAll(async () => {
	await closeTestDatabase();
});

beforeEach(async () => {
	vi.clearAllMocks();
	await setupTestDatabase();
});

async function seedEvent() {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'The Long Table',
			titleFr: 'La longue table',
			visibility: 'public',
			isPortfolio: true,
		})
		.returning();
	return event;
}

describe('project tint', () => {
	it('saves a tint, reads it back, then clears it', async () => {
		const event = await seedEvent();

		const { updateEvent } = await import('../../src/lib/server/services/events');
		await updateEvent(event.id, { tintColor: '#17100b' });
		const [saved] = await testDb.select().from(events).where(eq(events.id, event.id));
		expect(saved.tintColor).toBe('#17100b');

		await updateEvent(event.id, { tintColor: null });
		const [cleared] = await testDb.select().from(events).where(eq(events.id, event.id));
		expect(cleared.tintColor).toBeNull();
	});
});

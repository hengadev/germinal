// @vitest-environment node
//
// What Paramètres writes in the Journal: one line per thing changed, none when nothing changed.
// Real test database; only the storage of the files is replaced.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { asc } from 'drizzle-orm';
import { auditLog, media, siteSettings, users } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, MAINTENANCE_MODE: false },
	isBrevoConfigured: () => false,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/services/media', () => ({ deleteMedia: vi.fn() }));

let locals: { user: { id: string; role: string } };

beforeEach(async () => {
	await setupTestDatabase();
	const [admin] = await testDb
		.insert(users)
		.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'Ada', lastName: 'Admin', passwordHash: 'x', role: 'admin' })
		.returning();
	locals = { user: admin };
	await testDb
		.insert(siteSettings)
		.values({ id: 1 })
		.onConflictDoUpdate({
			target: siteSettings.id,
			set: { maintenanceMode: false, giftCardsEnabled: false, heroImageId: null, heroVideoId: null },
		});
});
afterAll(async () => {
	await closeTestDatabase();
});

async function act(name: string, fields: Record<string, string> = {}) {
	const { actions } = await import('../../src/routes/(admin)/admin/settings/+page.server');
	const request = new Request('https://admin.germinalstudio.co/admin/settings', {
		method: 'POST',
		body: new URLSearchParams(fields),
	});
	return actions[name]({ request, locals } as never) as Promise<Record<string, unknown>>;
}

const lines = async () =>
	(await testDb.select().from(auditLog).orderBy(asc(auditLog.createdAt))).map((line) => line.metadata);

async function file(type: 'image' | 'video') {
	const [row] = await testDb
		.insert(media)
		.values({ type, url: `https://files.example.com/${crypto.randomUUID()}`, s3Key: crypto.randomUUID(), mimeType: `${type}/any`, size: 1 })
		.returning();
	return row.id;
}

describe('a switch of Paramètres', () => {
	it.each([
		['toggleMaintenanceMode', 'maintenanceMode'],
		['toggleGiftCards', 'giftCardsEnabled'],
	])('%s writes each change once, and nothing when it was so already', async (action, field) => {
		expect(await act(action, { [field]: 'false' })).toMatchObject({ success: true });
		expect(await lines()).toEqual([]);

		await act(action, { [field]: 'true' });
		expect(await act(action, { [field]: 'true' })).toMatchObject({ success: true });
		expect(await lines()).toEqual([{ field, enabled: true }]);

		await act(action, { [field]: 'false' });
		expect(await lines()).toEqual([
			{ field, enabled: true },
			{ field, enabled: false },
		]);
	});

	it('is still changed when the Journal refuses the line', async () => {
		locals = { user: { id: crypto.randomUUID(), role: 'admin' } };

		expect(await act('toggleMaintenanceMode', { maintenanceMode: 'true' })).toMatchObject({ success: true });
		expect((await testDb.select().from(siteSettings))[0].maintenanceMode).toBe(true);
		expect(await lines()).toEqual([]);
	});
});

describe('the photo and the video of the first page', () => {
	it.each([
		['image', 'keepHeroImage', 'clearHeroImage', 'heroImage'],
		['video', 'keepHeroVideo', 'clearHeroVideo', 'heroVideo'],
	] as const)('the %s: one line when it is changed or taken away, none otherwise', async (type, keep, clear, field) => {
		await act(clear);
		expect(await lines()).toEqual([]);

		const mediaId = await file(type);
		await act(keep, { mediaId });
		expect(await act(keep, { mediaId })).toMatchObject({ success: true });
		expect(await lines()).toEqual([{ field }]);

		await act(clear);
		expect(await act(clear)).toMatchObject({ success: true });
		expect(await lines()).toEqual([{ field }, { field, cleared: true }]);
	});
});

describe('the sender address', () => {
	it('writes nothing when the default is asked back while it is already used', async () => {
		await act('resetSenderEmail');
		expect(await lines()).toEqual([]);
	});
});

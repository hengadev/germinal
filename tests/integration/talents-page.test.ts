// @vitest-environment node
/** The page of the Talents: all of them, and their categories with their three questions. */
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { talentCategories, talents } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
}));

const admin = { id: 'a1', email: 'admin@example.com', role: 'admin', createdAt: new Date() };

beforeEach(async () => {
	await setupTestDatabase();
	await testDb.delete(talentCategories);
});
afterAll(closeTestDatabase);

async function page() {
	const { load } = await import('../../src/routes/(admin)/admin/talents/+page.server');
	return (await load({ locals: { user: admin } } as never)) as Record<string, any>;
}

async function send(action: string, fields: Record<string, string>) {
	const { actions } = await import('../../src/routes/(admin)/admin/talents/+page.server');
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return actions[action]({
		request: new Request('http://admin.localhost/admin/talents', { method: 'POST', body }),
		locals: { user: admin },
	} as never) as Promise<any>;
}

const create = (displayNameFr: string, more: Record<string, string> = {}) =>
	send('createCategory', { displayNameFr, displayNameEn: '', published: 'true', ...more });
const stored = () => testDb.select().from(talentCategories).orderBy(asc(talentCategories.sortOrder), asc(talentCategories.name));
const listed = async () => (await page()).categories.map((c: { displayNameFr: string }) => c.displayNameFr);

describe('30 Talents', () => {
	beforeEach(async () => {
		await testDb.insert(talents).values(
			Array.from({ length: 30 }, (_, i) => ({
				firstName: 'Talent',
				lastName: `${i + 1}`,
				roleEn: 'Chef',
				roleFr: 'Cheffe',
				bioEn: 'Bio',
				bioFr: 'Bio',
				published: true,
				createdAt: new Date(2026, 0, i + 1),
			}))
		);
	});

	it('are all listed, the oldest too', async () => {
		const { talents: all } = await page();
		expect(all).toHaveLength(30);
		expect(all.map((t: { lastName: string }) => t.lastName)).toContain('1');
	});

	it('are all on the public home page', async () => {
		const { load } = await import('../../src/routes/(public)/+page.server');
		const home = (await load({} as never)) as Record<string, any>;
		expect(home.talents).toHaveLength(30);
	});
});

describe('a category', () => {
	it('is made from its French name, with accents', async () => {
		expect(await create('Œuvres d’été / Décor', { displayNameEn: 'Summer works' })).toMatchObject({
			success: 'Catégorie « Œuvres d’été / Décor » créée',
		});
		expect(await stored()).toMatchObject([
			{ name: 'oeuvres-d-ete-decor', slug: 'oeuvres-d-ete-decor', displayNameEn: 'Summer works', published: true, color: null },
		]);
	});

	it('with the same French name as another, has a technical name of its own', async () => {
		await create('Cuisine');
		await create('Cuisine');
		await create('cuisine', { published: 'false' });
		expect((await stored()).map((c) => [c.name, c.slug, c.sortOrder])).toEqual([
			['cuisine', 'cuisine', 0],
			['cuisine-2', 'cuisine-2', 1],
			['cuisine-3', 'cuisine-3', 2],
		]);
	});

	it('is refused without a French name, under its field', async () => {
		expect(await create('  ')).toMatchObject({ status: 400, data: { field: 'displayNameFr' } });
		expect(await stored()).toEqual([]);
	});

	it('changed, keeps its address, its colour and the rest', async () => {
		const [before] = await testDb
			.insert(talentCategories)
			.values({
				name: 'visual-arts', slug: 'visual', displayNameFr: 'Arts visuels', displayNameEn: 'Visual arts',
				color: '#aa0000', icon: 'palette', description: 'Peinture', sortOrder: 7,
			})
			.returning();

		await send('updateCategory', { id: before.id, displayNameFr: 'Arts plastiques', displayNameEn: 'Fine arts' });

		expect((await stored())[0]).toMatchObject({
			displayNameFr: 'Arts plastiques', displayNameEn: 'Fine arts', published: false,
			name: 'visual-arts', slug: 'visual', color: '#aa0000', icon: 'palette', description: 'Peinture', sortOrder: 7,
		});
	});

	it('moves up and down, and the public site lists them in that order', async () => {
		for (const name of ['Arts', 'Cuisine', 'Danse']) await create(name);
		const danse = (await stored())[2];

		await send('moveCategory', { id: danse.id, direction: 'up' });
		await send('moveCategory', { id: danse.id, direction: 'up' });
		expect(await listed()).toEqual(['Danse', 'Arts', 'Cuisine']);
		await send('moveCategory', { id: danse.id, direction: 'up' });
		await send('moveCategory', { id: danse.id, direction: 'down' });
		expect(await listed()).toEqual(['Arts', 'Danse', 'Cuisine']);

		const { load } = await import('../../src/routes/(public)/talents/+page.server');
		const site = (await load({} as never)) as Record<string, any>;
		expect(site.categories.map((c: { displayNameFr: string }) => c.displayNameFr)).toEqual(['Arts', 'Danse', 'Cuisine']);
	});

	it('moved among some that had the same number, moves alone', async () => {
		await testDb.insert(talentCategories).values(
			['a', 'b', 'c', 'd'].map((name) => ({ name, slug: name, displayNameFr: name.toUpperCase(), displayNameEn: name }))
		);
		const c = (await testDb.select().from(talentCategories).where(eq(talentCategories.name, 'c')))[0];

		await send('moveCategory', { id: c.id, direction: 'up' });

		expect(await listed()).toEqual(['A', 'C', 'B', 'D']);
	});

	it('that a Talent uses is not deleted, and the Talent keeps it', async () => {
		await create('Cuisine');
		const [category] = await stored();
		await testDb.insert(talents).values({ firstName: 'Anna', lastName: 'Blum', roleEn: 'Chef', roleFr: 'Cheffe', bioEn: 'Bio', bioFr: 'Bio', categoryId: category.id });

		expect(await send('deleteCategory', { id: category.id })).toMatchObject({ status: 400 });
		expect(await stored()).toHaveLength(1);
		expect((await testDb.select().from(talents))[0].categoryId).toBe(category.id);
	});
});

import { db } from '../db';
import { talentCategories, talents } from '../db/schema';
import { eq, sql } from 'drizzle-orm';
import { slugify } from '#lib/utils/slugify.ts';
import type { talentCategories as TalentCategory } from '#lib/server/db/schema.ts';
import type { InferSelectModel, InferInsertModel } from 'drizzle-orm';

export type TalentCategory = InferSelectModel<typeof TalentCategory>;
export type UpdateTalentCategoryInput = Partial<Omit<InferInsertModel<typeof TalentCategory>, 'id' | 'createdAt' | 'updatedAt'>>;
/** What the Admin chooses of a category; the server makes the rest. */
export type CreateTalentCategoryInput = Pick<TalentCategory, 'displayNameFr' | 'displayNameEn' | 'published'>;

export async function getAllTalentCategories(options: { publishedOnly?: boolean } = {}) {
	const { publishedOnly = false } = options;

	const categories = await db.query.talentCategories.findMany({
		where: publishedOnly ? eq(talentCategories.published, true) : undefined,
		orderBy: [talentCategories.sortOrder, talentCategories.name],
		with: {
			talents: {
				columns: {
					id: true,
				},
			},
		},
	});

	// Add talent count to each category
	return categories.map((category: typeof categories[number]) => ({
		...category,
		talentCount: category.talents?.length ?? 0,
	}));
}

export async function getTalentCategoryById(id: string) {
	const category = await db.query.talentCategories.findFirst({
		where: eq(talentCategories.id, id),
	});

	if (!category) {
		throw new Error('Talent category not found');
	}

	return category;
}

export async function getTalentCategoryBySlug(slug: string) {
	const category = await db.query.talentCategories.findFirst({
		where: eq(talentCategories.slug, slug),
	});

	if (!category) {
		throw new Error('Talent category not found');
	}

	return category;
}

/** The name and the address of a category, from its French name: letters, figures and hyphens. */
export function technicalName(french: string): string {
	// What `slugify` would drop, and glue the words around it.
	const spaced = french.replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').replace(/[’'/.·_]/g, ' ');
	// Short of the column, for the number that may follow.
	return slugify(spaced.trim()).slice(0, 90).replace(/-+$/, '') || 'categorie';
}

/** A new category goes last. Its technical name is numbered when another already has it. */
export async function createTalentCategory(input: CreateTalentCategoryInput) {
	const [{ last }] = await db
		.select({ last: sql<number | null>`max(${talentCategories.sortOrder})` })
		.from(talentCategories);
	const base = technicalName(input.displayNameFr);

	// The database says which names are taken, also by a category created meanwhile.
	for (let n = 1; ; n++) {
		const key = n === 1 ? base : `${base}-${n}`;
		const [category] = await db
			.insert(talentCategories)
			.values({ ...input, name: key, slug: key, sortOrder: (last ?? -1) + 1 })
			.onConflictDoNothing()
			.returning();
		if (category) return category;
	}
}

export async function updateTalentCategory(id: string, input: UpdateTalentCategoryInput) {
	const [updated] = await db.update(talentCategories)
		.set({ ...input, updatedAt: new Date() })
		.where(eq(talentCategories.id, id))
		.returning();

	if (!updated) {
		throw new Error('Talent category not found');
	}

	return updated;
}

export async function deleteTalentCategory(id: string) {
	// Check if category has talents
	const categoryWithTalents = await db.query.talentCategories.findFirst({
		where: eq(talentCategories.id, id),
		with: {
			talents: true,
		},
	});

	if (!categoryWithTalents) {
		throw new Error('Talent category not found');
	}

	if (categoryWithTalents.talents && categoryWithTalents.talents.length > 0) {
		throw new Error('Cannot delete category with associated talents');
	}

	await db.delete(talentCategories).where(eq(talentCategories.id, id));
}

/**
 * One place up or down, among the categories as they are listed. All are numbered again from
 * what is on screen: two that had the same number stay where they were.
 */
export async function moveTalentCategory(id: string, direction: 'up' | 'down') {
	await db.transaction(async (tx: typeof db) => {
		// Two moves at once: the second one starts from what the first has left.
		await tx.select({ id: talentCategories.id }).from(talentCategories).for('update');
		const rows = await tx
			.select({ id: talentCategories.id, sortOrder: talentCategories.sortOrder })
			.from(talentCategories)
			.orderBy(talentCategories.sortOrder, talentCategories.name);

		const from = rows.findIndex((row) => row.id === id);
		if (from === -1) throw new Error('Talent category not found');
		const to = from + (direction === 'up' ? -1 : 1);
		if (to < 0 || to >= rows.length) return;
		[rows[from], rows[to]] = [rows[to], rows[from]];

		for (const [position, row] of rows.entries()) {
			if (row.sortOrder === position) continue;
			await tx
				.update(talentCategories)
				.set({ sortOrder: position, updatedAt: new Date() })
				.where(eq(talentCategories.id, row.id));
		}
	});
}

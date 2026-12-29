import type { PageServerLoad, Actions } from './$types';
import { fail } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { logger } from '#lib/server/logger.ts';
import { env } from '#lib/server/env.ts';
import { MOCK_TALENTS, MOCK_TALENT_CATEGORIES } from '#lib/mock-data.ts';
import type { TalentWithMedia } from '#lib/types/talents.ts';
import { followFrench } from '#lib/server/services/event-translation.ts';
import { getTranslator, isTranslationEnabled } from '#lib/server/services/translator.ts';

type CategoryNames = { displayNameEn: string; displayNameFr: string };

/** The saved names of a talent category, to compare the French with. */
async function storedCategory(id: string): Promise<CategoryNames | null> {
	if (env.USE_MOCK_DATA) return MOCK_TALENT_CATEGORIES.find((c) => c.id === id) ?? null;
	const { getTalentCategoryById } = await import('#lib/server/services/talent-categories.ts');
	return getTalentCategoryById(id).catch(() => null);
}

/** A category's English display name, generated from the French (DeepL);
 * the French itself when nothing translates it. */
async function englishCategoryName(fr: string, posted: FormDataEntryValue | null, stored: CategoryNames | null): Promise<string> {
	const english = await followFrench(
		[{
			fr: fr.trim() || null,
			en: typeof posted === 'string' && posted.trim() ? posted.trim() : null,
			storedFr: stored?.displayNameFr ?? null,
			storedEn: stored?.displayNameEn ?? null,
			required: true,
			maxLength: 100,
		}],
		getTranslator()
	);
	if (english.translationFailed) {
		logger.error({ err: english.error }, 'Talent category English translation failed');
	}
	return english.value[0] ?? fr;
}

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);

	if (env.USE_MOCK_DATA) {
		return {
			talents: MOCK_TALENTS as unknown as TalentWithMedia[],
			categories: MOCK_TALENT_CATEGORIES,
			englishAuto: isTranslationEnabled(),
		};
	}

	const { getAllTalents } = await import('#lib/server/services/talents.ts');
	const { getAllTalentCategories } = await import('#lib/server/services/talent-categories.ts');
	const [result, categories] = await Promise.all([
		// All of them: the page is one list, which its search goes through.
		getAllTalents({ publishedOnly: false, limit: 1000 }),
		getAllTalentCategories({ publishedOnly: false }),
	]);

	return {
		talents: result.data as TalentWithMedia[],
		categories,
		englishAuto: isTranslationEnabled(),
	};
};

/** The three things a category asks, or the field that is refused. */
function categoryForm(formData: FormData) {
	const text = (name: string) => {
		const value = formData.get(name);
		return typeof value === 'string' ? value.trim() : '';
	};
	const displayNameFr = text('displayNameFr');
	const displayNameEn = text('displayNameEn');
	const published = formData.get('published') === 'true';

	const refused = (field: string, error: string) => ({ refused: { field, error } });
	if (!displayNameFr) return refused('displayNameFr', 'Le nom est requis');
	if (displayNameFr.length > 100) return refused('displayNameFr', '100 caractères au maximum.');
	if (displayNameEn.length > 100) return refused('displayNameEn', '100 caractères au maximum.');
	return { displayNameFr, displayNameEn, published };
}

export const actions: Actions = {
	deleteTalent: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');

		if (!id || typeof id !== 'string') {
			return fail(400, { error: "L'identifiant du talent est requis" });
		}

		if (env.USE_MOCK_DATA) {
			const talentIndex = MOCK_TALENTS.findIndex((t) => t.id === id);
			if (talentIndex === -1) return fail(404, { error: 'Talent introuvable' });
			const talent = MOCK_TALENTS[talentIndex];
			MOCK_TALENTS.splice(talentIndex, 1);
			return { success: `Talent "${talent.firstName} ${talent.lastName}" supprimé` };
		}

		const { deleteTalent } = await import('#lib/server/services/talents.ts');
		try {
			await deleteTalent(id);

			const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
			await recordAuditLog({
				adminId: locals.user!.id,
				action: 'talent.delete',
				entityType: 'talent',
				entityId: id,
			});

			return { success: 'Talent supprimé avec succès' };
		} catch (error) {
			logger.error({ err: error }, 'Error deleting talent');
			return fail(500, { error: 'Impossible de supprimer le talent' });
		}
	},

	createCategory: async ({ request, locals }) => {
		requireAdmin(locals);
		const asked = categoryForm(await request.formData());
		if ('refused' in asked) return fail(400, asked.refused);
		const { displayNameFr, published } = asked;
		// The English name is generated from the French unless typed here.
		const displayNameEn = await englishCategoryName(displayNameFr, asked.displayNameEn, null);
		const success = `Catégorie « ${displayNameFr} » créée`;

		if (env.USE_MOCK_DATA) {
			const { technicalName } = await import('#lib/server/services/talent-categories.ts');
			const key = `${technicalName(displayNameFr)}-${MOCK_TALENT_CATEGORIES.length + 1}`;
			MOCK_TALENT_CATEGORIES.push({
				id: String(MOCK_TALENT_CATEGORIES.length + 1),
				name: key, slug: key, displayNameEn, displayNameFr,
				description: null, icon: null, color: null,
				sortOrder: MOCK_TALENT_CATEGORIES.length,
				published,
				createdAt: new Date(),
				updatedAt: new Date(),
				talentCount: 0,
			} as unknown as typeof MOCK_TALENT_CATEGORIES[number]);
			return { success };
		}

		const { createTalentCategory } = await import('#lib/server/services/talent-categories.ts');
		try {
			await createTalentCategory({ displayNameFr, displayNameEn, published });
			return { success };
		} catch (error) {
			logger.error({ err: error }, 'Error creating talent category');
			return fail(500, { error: 'Impossible de créer la catégorie' });
		}
	},

	updateCategory: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant de la catégorie est requis" });
		const asked = categoryForm(formData);
		if ('refused' in asked) return fail(400, asked.refused);
		const { displayNameFr, published } = asked;
		// The English name follows the French unless edited in this save.
		const displayNameEn = await englishCategoryName(displayNameFr, asked.displayNameEn, await storedCategory(id));
		const success = `Catégorie « ${displayNameFr} » mise à jour`;
		// The rest, its address above all, stays as it was stored: links may hold it.
		const changes = { displayNameFr, displayNameEn, published };

		if (env.USE_MOCK_DATA) {
			const category = MOCK_TALENT_CATEGORIES.find((c) => c.id === id);
			if (!category) return fail(404, { error: 'Catégorie introuvable' });
			Object.assign(category, changes, { updatedAt: new Date() });
			return { success };
		}

		const { updateTalentCategory } = await import('#lib/server/services/talent-categories.ts');
		try {
			await updateTalentCategory(id, changes);
			return { success };
		} catch (error) {
			logger.error({ err: error }, 'Error updating talent category');
			return fail(500, { error: 'Impossible de mettre à jour la catégorie' });
		}
	},

	moveCategory: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');
		const direction = formData.get('direction');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant de la catégorie est requis" });
		if (direction !== 'up' && direction !== 'down') return fail(400, { error: 'Sens inconnu' });
		const success = 'Ordre des catégories enregistré';

		if (env.USE_MOCK_DATA) {
			const from = MOCK_TALENT_CATEGORIES.findIndex((c) => c.id === id);
			const to = from + (direction === 'up' ? -1 : 1);
			if (from === -1) return fail(404, { error: 'Catégorie introuvable' });
			if (to >= 0 && to < MOCK_TALENT_CATEGORIES.length) {
				MOCK_TALENT_CATEGORIES.splice(to, 0, ...MOCK_TALENT_CATEGORIES.splice(from, 1));
			}
			return { success };
		}

		const { moveTalentCategory } = await import('#lib/server/services/talent-categories.ts');
		try {
			await moveTalentCategory(id, direction);
			return { success };
		} catch (error) {
			logger.error({ err: error }, 'Error moving talent category');
			return fail(500, { error: 'Impossible de changer l’ordre' });
		}
	},

	deleteCategory: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const id = formData.get('id');

		if (!id || typeof id !== 'string') return fail(400, { error: "L'identifiant de la catégorie est requis" });

		if (env.USE_MOCK_DATA) {
			const idx = MOCK_TALENT_CATEGORIES.findIndex((c) => c.id === id);
			if (idx === -1) return fail(404, { error: 'Catégorie introuvable' });
			const category = MOCK_TALENT_CATEGORIES[idx];
			if (category.talentCount > 0) return fail(400, { error: 'Impossible de supprimer une catégorie contenant des talents' });
			MOCK_TALENT_CATEGORIES.splice(idx, 1);
			return { success: `Catégorie "${category.displayNameFr || category.displayNameEn}" supprimée` };
		}

		const { deleteTalentCategory } = await import('#lib/server/services/talent-categories.ts');
		try {
			await deleteTalentCategory(id);
			return { success: 'Catégorie supprimée avec succès' };
		} catch (error) {
			logger.error({ err: error }, 'Error deleting talent category');
			if (error instanceof Error && error.message.includes('Cannot delete category with associated talents')) {
				return fail(400, { error: 'Impossible de supprimer une catégorie contenant des talents' });
			}
			return fail(500, { error: 'Impossible de supprimer la catégorie' });
		}
	},
};

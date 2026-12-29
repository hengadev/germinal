import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import {
	cancelGiftCard,
	extendGiftCard,
	getGiftCard,
	resendGiftCardEmail
} from '#lib/server/services/gift-cards.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
	requireAdmin(locals);
	const result = await getGiftCard(params.id);
	if (!result) error(404, 'Carte introuvable');
	return result;
};

export const actions: Actions = {
	// « Prolonger » : move the card's last day.
	extend: async ({ locals, params, request }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const day = String(form.get('expiresAt') ?? '').trim();
		const result = await extendGiftCard(params.id, day, locals.user!.id);
		if (!result.ok) return fail(400, { extendError: result.error, field: result.field });
		return { extendSuccess: true, message: result.message };
	},

	// « Annuler la carte » : `balance` is what the question named as lost.
	cancel: async ({ locals, params, request }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const balance = Number(form.get('balance') ?? Number.NaN);
		const result = await cancelGiftCard(params.id, locals.user!.id, balance);
		// With what is left now, for the question to name it again.
		if (!result.ok)
			return fail(400, { error: result.error, balance: (await getGiftCard(params.id))?.card.balance });
		return { cancelSuccess: true };
	},

	// « Renvoyer l’email » : the card itself, to the address shown in the field.
	resend: async ({ locals, params, request }) => {
		requireAdmin(locals);
		const form = await request.formData();
		const result = await resendGiftCardEmail(params.id, String(form.get('email') ?? ''), locals.user!.id);
		if (!result.ok) return fail(400, { resendError: result.error, field: result.field });
		return { resendSuccess: true, message: result.message };
	}
};

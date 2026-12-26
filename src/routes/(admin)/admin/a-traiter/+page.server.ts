import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { recordGivenOtherwise } from '#lib/server/services/deposit.ts';
import { moneyAlerts } from '#lib/server/services/money-alerts.ts';
import { isUuid } from '#lib/utils/uuid.ts';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const alerts = await moneyAlerts();
	return {
		alerts: alerts.map((alert) => ({ ...alert, seatingStart: alert.seatingStart.toISOString() }))
	};
};

export const actions: Actions = {
	/** « C’est rendu »: what a gift card could not take was given back by hand. */
	givenOtherwise: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (typeof reservationId !== 'string' || !isUuid(reservationId)) return fail(400, { error: 'Réservation introuvable.' });
		const result = await recordGivenOtherwise({
			reservationId,
			upTo: Number(formData.get('upTo') || NaN),
			actorId: locals.user!.id
		});
		return result.ok ? { message: result.message } : fail(400, { error: result.error });
	}
};

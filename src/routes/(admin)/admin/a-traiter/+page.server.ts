import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { correctEmail, sendEmail, settleEmail } from '#lib/server/failed-email-actions.ts';
import { recordGivenOtherwise } from '#lib/server/services/deposit.ts';
import { failedEmails } from '#lib/server/services/failed-emails.ts';
import { moneyAlerts } from '#lib/server/services/money-alerts.ts';
import { CLOSINGS, closeRefusedRefund } from '#lib/server/services/refund-failure.ts';
import { isUuid } from '#lib/utils/uuid.ts';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const [alerts, emails] = await Promise.all([moneyAlerts(), failedEmails()]);
	return {
		emails: emails.map(({ failedAt, reservationId: _reservation, waitlistEntryId: _entry, ...email }) => ({ ...email, failedAt: failedAt.toISOString() })),
		alerts: alerts.map((alert) => ({ ...alert, seatingStart: alert.seatingStart.toISOString() }))
	};
};

export const actions: Actions = {
	sendEmail,
	correctEmail,
	settleEmail,
	/** « C’est rendu » on a refused refund: given by another means, or nothing left to give. */
	closeRefused: async ({ request, locals }) => {
		requireAdmin(locals);
		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (typeof reservationId !== 'string' || !isUuid(reservationId)) return fail(400, { error: 'Réservation introuvable.' });
		const how = CLOSINGS.find((closing) => closing === formData.get('how'));
		if (!how) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });
		const result = await closeRefusedRefund({
			reservationId,
			upTo: Number(formData.get('upTo') || NaN),
			how,
			actorId: locals.user!.id
		});
		return result.ok ? { message: result.message } : fail(400, { error: result.error });
	},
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

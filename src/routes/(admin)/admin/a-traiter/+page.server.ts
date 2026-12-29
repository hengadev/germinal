import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { recordGivenOtherwise } from '#lib/server/services/deposit.ts';
import { failedEmails } from '#lib/server/services/failed-emails.ts';
import { sendFailedEmail, settleFailedEmail, type EmailOutcome } from '#lib/server/services/failed-email-sending.ts';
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

const answer = (outcome: EmailOutcome) => {
	if (outcome.ok) return { message: outcome.message };
	const { ok: _ok, ...why } = outcome;
	return fail(why.field ? 400 : 409, why);
};

/** Which email, as the page showed it. */
async function emailOf(request: Request) {
	const form = await request.formData();
	const id = String(form.get('id') ?? '');
	const version = Number(form.get('version') || NaN);
	return isUuid(id) && Number.isInteger(version) ? { form, id, version, shown: String(form.get('shown') ?? '') } : null;
}
const OUT_OF_DATE = 'Cette page n’est plus à jour. Rechargez-la.';

export const actions: Actions = {
	/** « Renvoyer » an email: the same, to the address that the page shows. */
	sendEmail: async ({ request, locals }) => {
		requireAdmin(locals);
		const email = await emailOf(request);
		if (!email) return fail(400, { error: OUT_OF_DATE });
		const { id, version, shown } = email;
		return answer(await sendFailedEmail({ id, version, shown, actorId: locals.user!.id }));
	},
	/** « Corriger l’adresse et renvoyer ». */
	correctEmail: async ({ request, locals }) => {
		requireAdmin(locals);
		const email = await emailOf(request);
		if (!email) return fail(400, { error: OUT_OF_DATE });
		const { form, id, version, shown } = email;
		const corrected = { address: String(form.get('address') ?? ''), onReservation: form.get('onReservation') === 'yes' };
		return answer(await sendFailedEmail({ id, version, shown, corrected, actorId: locals.user!.id }));
	},
	/** « C’est réglé » on an email. */
	settleEmail: async ({ request, locals }) => {
		requireAdmin(locals);
		const email = await emailOf(request);
		if (!email) return fail(400, { error: OUT_OF_DATE });
		return answer(await settleFailedEmail({ id: email.id, version: email.version, actorId: locals.user!.id }));
	},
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

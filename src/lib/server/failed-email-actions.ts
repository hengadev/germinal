/** What À traiter and « Emails envoyés » both do of an email that did not leave. */
import { fail, type RequestEvent } from '@sveltejs/kit';
import { isUuid } from '#lib/utils/uuid.ts';
import { requireAdmin } from './auth-guards';
import { sendFailedEmail, settleFailedEmail, type EmailOutcome } from './services/failed-email-sending';

type Asked = Pick<RequestEvent, 'request' | 'locals'>;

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

/** « Renvoyer » an email: the same, to the address that the page shows. */
export async function sendEmail({ request, locals }: Asked) {
	requireAdmin(locals);
	const email = await emailOf(request);
	if (!email) return fail(400, { error: OUT_OF_DATE });
	const { id, version, shown } = email;
	return answer(await sendFailedEmail({ id, version, shown, actorId: locals.user!.id }));
}

/** « Corriger l’adresse et renvoyer ». */
export async function correctEmail({ request, locals }: Asked) {
	requireAdmin(locals);
	const email = await emailOf(request);
	if (!email) return fail(400, { error: OUT_OF_DATE });
	const { form, id, version, shown } = email;
	const corrected = { address: String(form.get('address') ?? ''), onReservation: form.get('onReservation') === 'yes' };
	return answer(await sendFailedEmail({ id, version, shown, corrected, actorId: locals.user!.id }));
}

/** « C’est réglé » on an email. */
export async function settleEmail({ request, locals }: Asked) {
	requireAdmin(locals);
	const email = await emailOf(request);
	if (!email) return fail(400, { error: OUT_OF_DATE });
	return answer(await settleFailedEmail({ id: email.id, version: email.version, actorId: locals.user!.id }));
}

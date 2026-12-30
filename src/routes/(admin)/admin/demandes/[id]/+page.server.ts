import { error, fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { getContactSubmissionById, updateDemande, createEventFromDemande, CreateEventFromDemandeError } from '#lib/server/services/contact.ts';
import { getEventById } from '#lib/server/services/events.ts';
import { recordAuditLog } from '#lib/server/services/audit-log.ts';
import { logger } from '#lib/server/logger.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import { parsePaymentWay, startingDepositRule, type PaymentWay } from '#lib/utils/pricing.ts';

export const load: PageServerLoad = async ({ locals, params }) => {
	requireAdmin(locals);
	if (!isUuid(params.id)) throw error(404, 'Demande introuvable');
	try {
		const demande = await getContactSubmissionById(params.id);
		// Honeypot-flagged submissions are invisible in the inbox (issue 069).
		if (demande.honeypot && demande.honeypot.trim() !== '') {
			throw error(404, 'Demande introuvable');
		}
		// The Event created from this Demande (issue 070), for the link to its editor.
		const linkedEvent = demande.eventId
			? await getEventById(demande.eventId, { withInternalNotes: false }).catch(() => null)
			: null;
		return { demande, linkedEvent };
	} catch (err) {
		// Any other failure is one: the page must not say that the Demande does not exist.
		if (err instanceof Error && err.message === 'Ce message n’existe plus. Rechargez la page.') throw error(404, 'Demande introuvable');
		throw err;
	}
};

/**
 * Stores the note and the status that the form carries. Null for a submission flagged by the
 * honeypot, which the inbox does not know.
 */
async function saveDemande(adminId: string, id: string, formData: FormData) {
	const before = await getContactSubmissionById(id);
	if (before.honeypot && before.honeypot.trim() !== '') return null;
	const demande = await updateDemande(id, {
		status: formData.get('status') ?? undefined,
		adminNote: formData.get('adminNote') ?? undefined,
	});

	if (before.status !== demande.status || before.adminNote !== demande.adminNote) {
		await recordAuditLog({
			adminId,
			action: 'demande.update',
			entityType: 'contact_submission',
			entityId: id,
			// The note's text is private; the audit entry only records the change.
			metadata: {
				before: { status: before.status, hadNote: before.adminNote !== null },
				after: { status: demande.status, hadNote: demande.adminNote !== null }
			}
		});
	}

	return demande;
}

export const actions: Actions = {
	save: async ({ locals, params, request }) => {
		requireAdmin(locals);
		const admin = locals.user!;
		const formData = await request.formData();

		try {
			const demande = await saveDemande(admin.id, params.id, formData);
			if (!demande) return fail(404, { success: false, error: 'Demande introuvable.' });

			return { success: true, demande };
		} catch (err) {
			logger.error({ err }, 'Failed to update demande');
			return fail(400, { success: false, error: 'Impossible d’enregistrer la demande.' });
		}
	},

	// « Créer l'événement » (issue 070): a privatisation Demande becomes a
	// Draft Event and the Admin lands in its editor.
	createEvent: async ({ locals, params, request }) => {
		requireAdmin(locals);
		const admin = locals.user!;

		// What is on screen is saved first: an Event is never made while it would be lost.
		let demande: Awaited<ReturnType<typeof saveDemande>>;
		let way: PaymentWay | null;
		try {
			const formData = await request.formData();
			way = parsePaymentWay(formData.get('payment'));
			demande = await saveDemande(admin.id, params.id, formData);
		} catch (err) {
			logger.error({ err }, 'Failed to update demande before creating its event');
			return fail(400, { success: false, createError: 'Impossible d’enregistrer la demande : l’événement n’est pas créé.' });
		}
		if (!demande) return fail(404, { success: false, createError: 'Demande introuvable.' });
		if (!way) {
			return fail(400, { success: false, demande, createError: 'Choisissez comment vos clients paient.' });
		}

		let eventId: string;
		try {
			const { event, created } = await createEventFromDemande(params.id, startingDepositRule(way));
			eventId = event.id;

			if (created) {
				await recordAuditLog({
					adminId: admin.id,
					action: 'demande.create_event',
					entityType: 'contact_submission',
					entityId: params.id,
					// The request's details live in the Event's Internal Notes.
					metadata: { eventId: event.id }
				});
			}
		} catch (err) {
			if (err instanceof CreateEventFromDemandeError) {
				return fail(err.status, { success: false, demande, createError: err.message });
			}
			logger.error({ err }, 'Failed to create event from demande');
			return fail(400, { success: false, demande, createError: 'Impossible de créer l\u2019événement.' });
		}
		// Outside the try: redirect() throws, and the catch would take it for
		// a failure.
		redirect(303, `/admin/events/${eventId}`);
	},
};

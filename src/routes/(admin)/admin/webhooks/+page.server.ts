import { env } from '#lib/server/env.ts';
import { fail } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import type { PageServerLoad, Actions } from './$types';
import { isUuid } from '#lib/utils/uuid.ts';
import { adminSeatingTitle } from '#lib/utils/seating-title.ts';
import { adminEventTitle } from '#lib/utils/event-text.ts';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	if (env.USE_MOCK_DATA) {
		// Mock mode - return empty array
		return {
			payments: []
		};
	}

	// Database mode - use actual database
	const { db } = await import('#lib/server/db/index.ts');
	const { payments } = await import('#lib/server/db/schema.ts');
	const { desc, isNull } = await import('drizzle-orm');

	const { ANONYMISED_EMAIL } = await import('#lib/server/jobs/purge-personal-data.ts');
	const { nextOf } = await import('#lib/server/services/payment-reading.ts');

	// Find payments where webhookProcessedAt is NULL (webhook not processed)
	const unprocessedPayments = await db.query.payments.findMany({
		where: isNull(payments.webhookProcessedAt),
		orderBy: [desc(payments.createdAt)],
		with: {
			reservation: {
				columns: {
					id: true,
					guestName: true,
					guestEmail: true,
					status: true
				},
				with: {
					eventSession: {
						columns: {
							titleEn: true,
							titleFr: true,
							startTime: true
						},
						with: {
							event: {
								columns: {
									titleEn: true,
									titleFr: true,
									timeZone: true
								}
							}
						}
					}
				}
			}
		}
	});

	return {
		payments: unprocessedPayments.map((p: typeof unprocessedPayments[number]) => ({
			id: p.id,
			stripePaymentIntentId: p.stripePaymentIntentId,
			status: p.status,
			amount: p.amount,
			currency: p.currency,
			lastError: p.lastError,
			createdAt: p.createdAt.toISOString(),
			next: nextOf(p, p.reservation?.status),
			reservation: p.reservation ? {
				id: p.reservation.id,
				guestName: p.reservation.guestEmail === ANONYMISED_EMAIL ? 'Client effacé' : p.reservation.guestName,
				status: p.reservation.status,
				sessionTitle: adminSeatingTitle(p.reservation.eventSession, { timeZone: p.reservation.eventSession.event.timeZone }),
				eventTitle: adminEventTitle(p.reservation.eventSession.event)
			} : null
		}))
	};
};

export const actions: Actions = {
	retry: async ({ request, locals }) => {
		requireAdmin(locals);
		if (env.USE_MOCK_DATA) return { message: 'La réservation est confirmée.' };

		const form = await request.formData();
		const paymentId = form.get('paymentId');
		if (typeof paymentId !== 'string' || !isUuid(paymentId)) return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la.' });
		const { readPaymentAgain } = await import('#lib/server/services/payment-reading.ts');
		const outcome = await readPaymentAgain({ paymentId, expected: String(form.get('next') ?? ''), actorId: locals.user!.id });
		return outcome.ok ? { message: outcome.message } : fail(409, { error: outcome.error });
	}
};

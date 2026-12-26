import { DEFAULT_EVENT_TIME_ZONE } from '#lib/utils/event-time.ts';
import { fail } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS } from '#lib/mock-data.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { phoneProblem } from '#lib/utils/phone.ts';
import type { PageServerLoad, Actions } from './$types';
import { seatingTitle } from '#lib/utils/seating-title.ts';
import { NAME_PART_MAX_LENGTH, joinName, nameFromInput } from '#lib/utils/person-name.ts';

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);

	if (env.USE_MOCK_DATA) {
		const now = new Date();
		const sessions = MOCK_SESSIONS
			.filter((s: any) => s.published && new Date(s.startTime) > now && s.availableCapacity > 0)
			.map((s: any) => {
				const event = MOCK_EVENTS.find((e: any) => e.id === s.eventId);
				return {
					id: s.id,
					titleEn: seatingTitle(s, 'en', { timeZone: event?.timeZone ?? DEFAULT_EVENT_TIME_ZONE }),
					eventTitle: event?.titleEn || '',
					startTime: new Date(s.startTime).toISOString(),
					availableCapacity: s.availableCapacity,
					priceAmount: s.priceAmount,
					currency: s.currency,
				};
			})
			.sort((a, b) => a.startTime.localeCompare(b.startTime));

		return { sessions };
	}

	const { db } = await import('#lib/server/db/index.ts');
	const { eventSessions } = await import('#lib/server/db/schema.ts');
	const { and, eq, gt, asc } = await import('drizzle-orm');

	const upcomingSessions = await db.query.eventSessions.findMany({
		where: and(
			eq(eventSessions.published, true),
			gt(eventSessions.startTime, new Date())
			// Issue 045: a Comp may overflow a full Seating, so full Seatings
			// stay selectable (with a warning) — capacity limits online booking.
		),
		orderBy: [asc(eventSessions.startTime)],
		with: {
			event: {
				columns: { titleEn: true, timeZone: true },
			},
		},
	});
	// Normal price per seat: the Seating's Service price (issue 022).
	const { getSeatingPrices } = await import('#lib/server/services/service-pricing.ts');
	const prices = await getSeatingPrices(upcomingSessions.map((s: typeof upcomingSessions[number]) => s.id));

	return {
		sessions: upcomingSessions.map((s: typeof upcomingSessions[number]) => ({
			id: s.id,
			titleEn: seatingTitle(s, 'en', { timeZone: s.event.timeZone }),
			eventTitle: s.event.titleEn,
			startTime: s.startTime.toISOString(),
			availableCapacity: s.availableCapacity,
			priceAmount: prices.get(s.id)?.amount ?? null,
			currency: prices.get(s.id)?.currency ?? 'EUR',
		})),
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		requireAdmin(locals);

		const formData = await request.formData();
		const sessionId = formData.get('sessionId')?.toString();
		const { firstName, lastName } = nameFromInput({
			firstName: formData.get('firstName')?.toString(),
			lastName: formData.get('lastName')?.toString(),
			name: formData.get('name')?.toString(),
		});
		const name = joinName(firstName, lastName);
		const email = formData.get('email')?.toString().trim();
		const phone = formData.get('phone')?.toString().trim();
		const quantityRaw = formData.get('quantity')?.toString();
		const notificationPreference = formData.get('notificationPreference')?.toString() as
			| 'email'
			| 'sms'
			| 'both'
			| undefined;

		if (!sessionId) {
			return fail(400, { error: 'Veuillez sélectionner une session' });
		}
		if (!name) {
			return fail(400, { error: "Le prénom ou le nom de l'invité est requis" });
		}
		if (firstName.length > NAME_PART_MAX_LENGTH || lastName.length > NAME_PART_MAX_LENGTH) {
			return fail(400, { error: 'Le prénom et le nom font au plus 100 caractères' });
		}
		if (!email || !email.includes('@')) {
			return fail(400, { error: "Un email d'invité valide est requis" });
		}

		const wrongPhone = phoneProblem(phone ?? '');
		if (wrongPhone) {
			return fail(400, { error: wrongPhone });
		}

		const quantity = parseInt(quantityRaw ?? '1', 10);
		if (!Number.isFinite(quantity) || quantity < 1) {
			return fail(400, { error: 'La quantité doit être un nombre entier positif' });
		}

		if (env.USE_MOCK_DATA) {
			return {
				success: true,
				message: `Invitation créée pour ${name} (mock — non persistée)`,
				reservationId: null,
			};
		}

		try {
			const { createCompReservation } = await import('#lib/server/services/reservations.ts');
			const result = await createCompReservation({
				sessionId,
				email,
				firstName,
				lastName,
				phone: phone || undefined,
				quantity,
				notificationPreference,
			});

			const overflowSuffix =
				result.overflowSeats > 0
					? `, ${result.overflowSeats} place${result.overflowSeats > 1 ? 's' : ''} au-delà de la capacité`
					: '';
			return {
				success: true,
				message: `Invitation créée pour ${name}${overflowSuffix}`,
				reservationId: result.reservation.id,
			};
		} catch (err) {
			return fail(400, {
				error: err instanceof Error ? err.message : 'Échec de la création de l\'invitation',
			});
		}
	},
};

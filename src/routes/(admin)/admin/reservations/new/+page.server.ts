import { dayOf, serviceKindOf } from '#lib/utils/event-time.ts';
import { formatDay, hourOf, plain, zoneNote } from '#lib/utils/french-dates.ts';
import { fail } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { MOCK_EVENTS, MOCK_SESSIONS } from '#lib/mock-data.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { isTwilioEnabled } from '#lib/server/services/sms.ts';
import { ticketMobile } from '#lib/server/services/ticket-ways.ts';
import { DIETARY_REQUIREMENTS_MAX_LENGTH, needsDietaryConsent } from '#lib/utils/dietary-requirements.ts';
import type { TicketDelivery } from '#lib/server/services/ticket-notifications.ts';
import { phoneProblem, readablePhone } from '#lib/utils/phone.ts';
import type { PageServerLoad, Actions } from './$types';
import { NAME_PART_MAX_LENGTH, joinName, nameFromInput } from '#lib/utils/person-name.ts';

interface Titled {
	titleFr?: string | null;
	titleEn?: string | null;
}

/**
 * One line of the list, on the Event's clock (ADR 0006): « dim. 27 déc., 12 h 00 —
 * Table d'hiver, déjeuner · 13 places ». The date comes first: a phone shows
 * only the beginning.
 */
function seatingLabel(
	seating: Titled & { startTime: Date | string; availableCapacity: number | null },
	event: Titled & { timeZone: string }
): string {
	const { startTime: start, availableCapacity: left } = seating;
	const zone = event.timeZone;
	const year = (instant: Date | string) => dayOf(instant, zone).slice(0, 4);
	const date = formatDay(dayOf(start, zone), {
		weekday: 'short',
		day: 'numeric',
		month: 'short',
		year: year(start) === year(new Date()) ? undefined : 'numeric',
	});
	const meal = serviceKindOf(start, zone) === 'lunch' ? 'déjeuner' : 'dîner';
	const name = [event.titleFr || event.titleEn, seating.titleFr?.trim() || seating.titleEn?.trim() || meal];
	const seats = left === null ? 'sans limite' : left === 0 ? 'complet' : `${left} place${left > 1 ? 's' : ''}`;
	const note = zoneNote(start, zone);
	const hour = `${hourOf(start, zone)}${note ? ` (${note})` : ''}`;
	// An option of a list: nothing wraps there, and it is found by its text.
	return `${plain(`${date}, ${hour}`)} — ${name.filter(Boolean).join(', ')} · ${seats}`;
}

export const load: PageServerLoad = async ({ locals }) => {
	requireAdmin(locals);
	const textMessages = isTwilioEnabled();

	if (env.USE_MOCK_DATA) {
		const now = new Date();
		const sessions = MOCK_SESSIONS
			.filter((s: any) => s.published && new Date(s.startTime) > now && s.availableCapacity > 0)
			.sort((a: any, b: any) => +new Date(a.startTime) - +new Date(b.startTime))
			.map((s: any) => ({
				id: s.id,
				label: seatingLabel(s, MOCK_EVENTS.find((e: any) => e.id === s.eventId)!),
				availableCapacity: s.availableCapacity,
				priceAmount: s.priceAmount,
				currency: s.currency,
			}));

		return { sessions, textMessages };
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
				columns: { titleFr: true, titleEn: true, timeZone: true },
			},
		},
	});
	// Normal price per seat: the Seating's Service price (issue 022).
	const { getSeatingPrices } = await import('#lib/server/services/service-pricing.ts');
	const prices = await getSeatingPrices(upcomingSessions.map((s: typeof upcomingSessions[number]) => s.id));

	return {
		sessions: upcomingSessions.map((s: typeof upcomingSessions[number]) => ({
			id: s.id,
			label: seatingLabel(s, s.event),
			availableCapacity: s.availableCapacity,
			priceAmount: prices.get(s.id)?.amount ?? null,
			currency: prices.get(s.id)?.currency ?? 'EUR',
		})),
		textMessages,
	};
};

/** What the admin reads once the invitation is made: how its Ticket left, or that it did not. */
function whatWasSent(ticket: TicketDelivery, name: string, email: string, mobile: string): { message: string; warning?: string } {
	const ways = [ticket.email && `par email à ${email}`, ticket.sms && `par SMS au ${readablePhone(mobile)}`].filter(Boolean);
	if (ways.length === 0) {
		return {
			warning: 'Le billet n’est pas parti',
			message: `L’invitation de ${name} est créée. Renvoyez-lui son billet avec « Renvoyer le billet ».`,
		};
	}
	const missing = ticket.sms === false ? 'Le SMS' : ticket.email === false ? 'L’email' : undefined;
	return {
		message: `Le billet de ${name} est envoyé ${ways.join(' et ')}${missing ? ' seulement' : ''}.`,
		warning: missing && `${missing} n’est pas parti`,
	};
}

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
		const email = formData.get('email')?.toString().trim() ?? '';
		const phone = formData.get('phone')?.toString().trim() ?? '';
		const quantityRaw = formData.get('quantity')?.toString();

		if (!sessionId) {
			return fail(400, { error: 'Choisissez une séance.', field: 'sessionId' });
		}
		if (!name) {
			return fail(400, { error: 'Il faut le prénom ou le nom de l’invité.', field: 'firstName' });
		}
		if (firstName.length > NAME_PART_MAX_LENGTH || lastName.length > NAME_PART_MAX_LENGTH) {
			const field = firstName.length > NAME_PART_MAX_LENGTH ? 'firstName' : 'lastName';
			return fail(400, { error: 'Le prénom et le nom font au plus 100 caractères', field });
		}

		const wrongPhone = phoneProblem(phone);
		if (wrongPhone) {
			return fail(400, { error: wrongPhone, field: 'phone' });
		}
		// The Ticket has to have somewhere to go: an address, or a mobile where texts are on.
		const mobile = ticketMobile(phone);
		if (email ? !email.includes('@') : !mobile) {
			const error = `Il faut un email${isTwilioEnabled() ? ' ou un mobile' : ''} valide pour envoyer le billet.`;
			return fail(400, { error, field: 'email' });
		}

		const quantity = parseInt(quantityRaw ?? '1', 10);
		if (!Number.isFinite(quantity) || quantity < 1) {
			return fail(400, { error: 'La quantité doit être un nombre entier positif', field: 'quantity' });
		}

		// A textarea has its own ends of line.
		const dietary = (formData.get('dietary')?.toString() ?? '').replace(/\r\n/g, '\n').trim();
		if (dietary.length > DIETARY_REQUIREMENTS_MAX_LENGTH) {
			return fail(400, { error: `${DIETARY_REQUIREMENTS_MAX_LENGTH} caractères au plus.`, field: 'dietary' });
		}
		if (needsDietaryConsent(dietary, formData.has('dietaryConsent'))) {
			return fail(400, { error: 'Cochez la case pour enregistrer cette information.', field: 'dietaryConsent' });
		}

		if (env.USE_MOCK_DATA) {
			return {
				success: true,
				message: `Invitation de ${name} (mock — non persistée)`,
				reservationId: null,
			};
		}

		try {
			const { createCompReservation } = await import('#lib/server/services/reservations.ts');
			const { reservation, overflowSeats, ticket } = await createCompReservation({
				sessionId,
				email: email || undefined,
				firstName,
				lastName,
				phone: phone || undefined,
				quantity,
				// What was typed says how to reach this Guest; the box, whether to text them too.
				notificationPreference: !mobile ? 'email' : !email ? 'sms' : formData.has('alsoByText') ? 'both' : 'email',
				locale: formData.get('locale') === 'en' ? 'en' : 'fr',
				dietaryRequirements: dietary || undefined,
			});

			const { message, warning } = whatWasSent(ticket, name, email, mobile ?? '');
			const overflow =
				overflowSeats > 0 ? ` ${overflowSeats} place${overflowSeats > 1 ? 's' : ''} au-delà de la capacité.` : '';
			return { success: true, message: message + overflow, warning, reservationId: reservation.id };
		} catch (err) {
			// A failed query names what was typed, the allergy with it: not said, not logged.
			const written = err instanceof Error && !('query' in err);
			return fail(400, {
				error: written ? err.message : 'Échec de la création de l\'invitation',
			});
		}
	},
};

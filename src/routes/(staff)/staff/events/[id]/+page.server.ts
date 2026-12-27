import { fail, redirect } from '@sveltejs/kit';
import { getDayAttendance, type TodaySeatingAttendance } from '#lib/server/services/attendance.ts';
import type { Actions, PageServerLoad } from './$types';
import {
	colleagueWith,
	getStaffEventAbout,
	getStaffEventAccess,
	seatingsForBookingClosure,
	setSeatingBookingsClosed,
	upcomingSeatingsForInvitation,
} from '#lib/server/services/staff-portal.ts';
import { getDayGuestList, dayGuestFields, lookupTicket, explainTicket, getTicketSeating } from '#lib/server/services/day-guest-list.ts';
import { scanParty } from '#lib/server/services/scan-party.ts';
import { isAllIn, usedTicketMessage } from '#lib/components/staff/arrivees/helpers.ts';
import { arrivalHour, recordCheckIn, undoLastCheckIn } from '#lib/server/services/check-ins.ts';
import { createWalkIn } from '#lib/server/services/walk-ins.ts';
import { createCompOnTheSpot } from '#lib/server/services/comps.ts';
import { removeSpotParty, spotPartySaved, withRemovable } from '#lib/server/services/spot-parties.ts';
import { settleBalance, settleBalanceWithGiftCard, undoSettleBalance, withOwnUndo } from '#lib/server/services/balance.ts';
import { findUsableGiftCard } from '#lib/server/services/gift-cards.ts';
import { getEventBrief } from '#lib/server/services/staff-brief.ts';
import { recordAuditLog } from '#lib/server/services/audit-log.ts';
import { moveReservation } from '#lib/server/services/moves.ts';
import { cancelParty, refundParty, withRefundInfo } from '#lib/server/services/party-cancel-refund.ts';
import { depositPaid } from '#lib/server/services/deposit.ts';
import { changeParty } from '#lib/server/services/party-size.ts';
import { withPartySizeInfo } from '#lib/server/services/day-guest-list.ts';
import { AMOUNT_REFUSAL, parseAmountInput } from '#lib/utils/currency.ts';
import { joinName, nameFromInput } from '#lib/utils/person-name.ts';
import { partySizeChangedFr } from '#lib/utils/party-size.ts';
import { phoneProblem } from '#lib/utils/phone.ts';
import { isUuid } from '#lib/utils/uuid.ts';
import { loginFor } from '#lib/server/login-return.ts';
import { countOpenTasks } from '#lib/server/services/staff-tasks.ts';

// The French refusal shown in place of a check-in button.
function refusalMessage(explanation: Awaited<ReturnType<typeof explainTicket>>): string {
	switch (explanation.reason) {
		case 'cancelled':
			return 'Cette réservation est annulée.';
		case 'not_confirmed':
			return "Cette réservation n'a pas été confirmée (paiement non finalisé).";
		case 'other_event':
			return 'Ce billet est pour un autre événement.';
		case 'other_day': {
			const label = new Intl.DateTimeFormat('fr-FR', {
				weekday: 'long',
				day: 'numeric',
				month: 'long',
				year: 'numeric',
				timeZone: 'UTC',
			}).format(new Date(`${explanation.day}T12:00:00Z`));
			return `Ce billet est pour le ${label}.`;
		}
		default:
			return 'Billet inconnu.';
	}
}

// « Aujourd'hui » : les chiffres du Jour en cours, sans aucune donnée
// nominative — des compteurs par séance seulement.
async function loadAujourdhui(eventId: string, day: string) {
	const t = await getDayAttendance(eventId, day, new Date());
	return {
		...t,
		services: t.services.map((service) => ({
			...service,
			seatings: service.seatings.map((s: TodaySeatingAttendance) => ({
				...s,
				startTime: s.startTime.toISOString(),
				endTime: s.endTime.toISOString()
			}))
		}))
	};
}

export const load: PageServerLoad = async ({ locals, params, url }) => {
	if (!locals.user) throw redirect(302, loginFor(url));
	// « À jour à … » : l'heure à laquelle les chiffres sont lus.
	const readAt = new Date().toISOString();

	const access = await getStaffEventAccess(locals.user, params.id);

	// Brief (issue 032): everyone sees the general part; a Staff member
	// only their own role's part, an Admin every part.
	const briefAll = await getEventBrief(params.id);
	const brief = {
		general: briefAll.general,
		roles: access.staffRoleId
			? briefAll.roles.filter((r) => r.staffRoleId === access.staffRoleId)
			: briefAll.roles,
	};

	// Arrivées needs a visible Day and the guest list; Cuisine, Dietary Requirements.
	const canArrivees = access.can('guest_list');
	const canCuisine = access.can('dietary');
	// « Aujourd'hui » (056) : pendant un Jour, dès qu'un champ d'invités est visible.
	const guestFields = dayGuestFields(access);
	const canAujourdhui =
		access.day !== null && (guestFields.guestList || guestFields.dietary || guestFields.contact);
	const canSeeArrivees = canArrivees || canCuisine;
	const isAdmin = locals.user.role === 'admin';
	const canCloseBookings = access.can('close_bookings');
	const canInvite = access.can('invite');
	return {
		readAt,
		access: {
			permissions: access.permissions,
			day: access.day,
			canSeeGuests: access.canSeeGuests,
			canArrivees,
			canAujourdhui,
			canCuisine,
			canManualCheckIn: access.can('manual_check_in'),
			canCorrect: access.can('correct_mistake'),
			canScan: access.can('scan_check_in'),
			canSettle: access.can('settle_balance'),
			canMove: access.can('move'),
			canWalkIn: access.can('walk_in'),
			canComp: access.can('comp'),
			canCancelRefund: access.can('cancel_refund'),
			canChangeParty: access.can('change_party'),
			canCloseBookings,
			canInvite,
		},
		// « Fermé aux réservations » (039) : les séances du Jour en cours,
		// ou — pour un Admin — toutes les séances à venir de l'événement.
		closeBookings: canCloseBookings
			? await seatingsForBookingClosure(params.id, access.day, isAdmin)
			: [],
		// « Nouvelle réservation » (040) : toute séance publiée à venir de
		// l'événement, pas seulement celle du Jour en cours.
		invite: canInvite ? await upcomingSeatingsForInvitation(params.id) : [],
		event: access.event,
		about: await getStaffEventAbout(access.event),
		// « 1 tâche à faire » : les siennes, pour qui a la permission Tâches.
		openTasks: access.can('tasks') ? await countOpenTasks(locals.user.id, params.id) : 0,
		staffRoleName: access.staffRoleName,
		brief,
		arrivees: canSeeArrivees ? await loadArrivees(access, params.id, locals.user.id) : null,
		// Whom to send a Guest without a Ticket to, for whoever cannot let them in.
		letsInByHand:
			canArrivees && !access.can('manual_check_in') ? await colleagueWith(params.id, 'manual_check_in') : null,
		// « Aujourd'hui » : les chiffres du Jour en cours, sans aucune donnée
		// nominative — des compteurs par séance seulement.
		aujourdhui: canAujourdhui && access.day !== null ? await loadAujourdhui(params.id, access.day) : null,
	};
};

/** The Day guest list, with each party's refund figures when the viewer can cancel/refund, its party-size figures when they can change the party's size, and how long they may undo what they have just settled. */
async function loadArrivees(access: Awaited<ReturnType<typeof getStaffEventAccess>>, eventId: string, viewerId: string) {
	const list = await getDayGuestList(access, eventId);
	if (list) await withOwnUndo(access, list, viewerId);
	if (list) await withRemovable(access, list, viewerId);
	if (list && access.can('cancel_refund')) await withRefundInfo(access, eventId, list);
	if (list && access.can('change_party')) await withPartySizeInfo(access, eventId, list);
	return list;
}

/** An arrival that waited on a shared phone, sent while somebody else is signed in: it keeps waiting. */
function ofAnotherAccount(formData: FormData, userId: string): boolean {
	const account = formData.get('account');
	return account !== null && account !== userId;
}
const OTHER_ACCOUNT = { error: 'Cette arrivée attend la personne qui l’a enregistrée.', otherAccount: true };

export const actions: Actions = {
	checkIn: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		// The Check-in permission is re-resolved on the server, never trusted
		// from the client.
		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		const guests = Number(formData.get('guests'));
		if (ofAnotherAccount(formData, locals.user.id)) return fail(409, OTHER_ACCOUNT);
		const recordedAt = arrivalHour(formData.get('waited'));
		if (!recordedAt && !access.can('manual_check_in')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de faire entrer à la main.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string' || !Number.isInteger(guests)) {
			return fail(400, { error: 'Requête invalide.' });
		}
		const clientId = formData.get('clientId');

		const result = await recordCheckIn({
			access,
			eventId: params.id,
			reservationId,
			guests,
			method: 'manual',
			actorId: locals.user.id,
			clientId: typeof clientId === 'string' && clientId !== '' ? clientId : undefined,
			recordedAt,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
		return { arrived: result.arrived };
	},

	walkIn: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.', walkIn: true });

		// The Walk-in permission is re-resolved on the server, never trusted
		// from the client.
		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const seatingId = formData.get('seatingId');
		// First and last name; a page cached before the split sends one name.
		const { firstName, lastName } = nameFromInput({
			firstName: formData.get('firstName')?.toString(),
			lastName: formData.get('lastName')?.toString(),
			name: formData.get('name')?.toString(),
		});
		const quantity = Number(formData.get('quantity'));
		const email = formData.get('email');
		const phone = formData.get('phone');
		const clientId = formData.get('clientId');

		if (!access.can('walk_in')) {
			return fail(403, { error: "Vous n'avez pas la permission d'ajouter un walk-in.", walkIn: true });
		}
		if (typeof seatingId !== 'string' || !Number.isInteger(quantity)) {
			return fail(400, { error: 'Requête invalide.', walkIn: true });
		}

		const result = await createWalkIn({
			access,
			eventId: params.id,
			seatingId,
			firstName,
			lastName,
			quantity,
			email: typeof email === 'string' && email.trim() !== '' ? email.trim() : undefined,
			phone: typeof phone === 'string' && phone.trim() !== '' ? phone.trim() : undefined,
			actorId: locals.user.id,
			clientId: typeof clientId === 'string' && clientId !== '' ? clientId : undefined,
		});
		if (!result.ok) return fail(422, { error: result.error, walkIn: true });
		return { saved: await spotPartySaved(result.reservationId) };
	},

	comp: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.', comp: true });

		// The "offer a Comp" permission is re-resolved on the server, never
		// trusted from the client.
		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const seatingId = formData.get('seatingId');
		// First and last name; a page cached before the split sends one name.
		const { firstName, lastName } = nameFromInput({
			firstName: formData.get('firstName')?.toString(),
			lastName: formData.get('lastName')?.toString(),
			name: formData.get('name')?.toString(),
		});
		const quantity = Number(formData.get('quantity'));
		const email = formData.get('email');
		const phone = formData.get('phone');
		const clientId = formData.get('clientId');

		if (!access.can('comp')) {
			return fail(403, { error: "Vous n'avez pas la permission d'offrir une invitation.", comp: true });
		}
		if (typeof seatingId !== 'string' || !Number.isInteger(quantity)) {
			return fail(400, { error: 'Requête invalide.', comp: true });
		}

		const result = await createCompOnTheSpot({
			access,
			eventId: params.id,
			seatingId,
			firstName,
			lastName,
			quantity,
			email: typeof email === 'string' && email.trim() !== '' ? email.trim() : undefined,
			phone: typeof phone === 'string' && phone.trim() !== '' ? phone.trim() : undefined,
			actorId: locals.user.id,
			clientId: typeof clientId === 'string' && clientId !== '' ? clientId : undefined,
		});
		if (!result.ok) return fail(422, { error: result.error, comp: true });
		return { saved: await spotPartySaved(result.reservationId) };
	},

	scan: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { scanRefusal: 'Non authentifié.' });

		// The scan Check-in permission is re-resolved on the server.
		const access = await getStaffEventAccess(locals.user, params.id);
		if (!access.can('scan_check_in')) {
			return fail(403, {
				scanRefusal: "Vous n'avez pas la permission de faire entrer par scan.",
			});
		}

		const formData = await request.formData();
		const token = formData.get('token');
		if (typeof token !== 'string' || !token) {
			return fail(400, { scanRefusal: 'Billet inconnu.' });
		}

		// A scan records nothing: it resolves the Ticket, or explains the refusal.
		const party = await lookupTicket(access, params.id, token);
		if (party) {
			// A scanner holds the guest list, so the party has its id and its Day.
			const seating = await getTicketSeating(params.id, access.day!, party.id!);
			const wire = scanParty(party, { timeZone: access.event.timeZone, ...seating });
			if (isAllIn(party)) {
				const name = access.can('guest_list') ? wire.guestName : null;
				return fail(422, { scanRefusal: usedTicketMessage(name, wire.quantity, wire.enteredAt) });
			}
			return { scan: { party: wire } };
		}
		const explanation = await explainTicket(params.id, token);
		return fail(422, { scanRefusal: refusalMessage(explanation) });
	},

	scanCheckIn: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.', reservationId: null });

		const access = await getStaffEventAccess(locals.user, params.id);
		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		const guests = Number(formData.get('guests'));
		if (ofAnotherAccount(formData, locals.user.id)) return fail(409, OTHER_ACCOUNT);
		const recordedAt = arrivalHour(formData.get('waited'));
		if (!recordedAt && !access.can('scan_check_in')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de faire entrer par scan.",
				reservationId,
			});
		}
		if (typeof reservationId !== 'string' || !Number.isInteger(guests)) {
			return fail(400, { error: 'Requête invalide.', reservationId });
		}
		const clientId = formData.get('clientId');

		const result = await recordCheckIn({
			access,
			eventId: params.id,
			reservationId,
			guests,
			method: 'scan',
			actorId: locals.user.id,
			clientId: typeof clientId === 'string' && clientId !== '' ? clientId : undefined,
			recordedAt,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
		return {
			arrived: result.arrived,
			scanCheckedIn: { guests, arrived: result.arrived, quantity: result.quantity },
		};
	},

	undoCheckIn: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (!access.can('correct_mistake')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de corriger une erreur.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}

		const result = await undoLastCheckIn({
			access,
			eventId: params.id,
			reservationId,
			actorId: locals.user.id,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
	},

	removeParty: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.' });

		// Who may remove the party is decided on the server, from who added it.
		const access = await getStaffEventAccess(locals.user, params.id);
		const reservationId = (await request.formData()).get('reservationId');
		if (typeof reservationId !== 'string' || !isUuid(reservationId)) {
			return fail(400, { error: 'Requête invalide.' });
		}

		const result = await removeSpotParty({ access, eventId: params.id, reservationId, actorId: locals.user.id });
		if (!result.ok) return fail(422, { error: result.error });
		return { removed: result };
	},

	settleBalance: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		// The settle permission is re-resolved on the server, never trusted
		// from the client.
		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (!access.can('settle_balance')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de régler un solde.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}

		const result = await settleBalance({
			access,
			eventId: params.id,
			reservationId,
			actorId: locals.user.id,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
	},

	settleBalanceWithGiftCard: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		const code = formData.get('code');
		if (!access.can('settle_balance')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de régler un solde.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string' || typeof code !== 'string' || !code.trim()) {
			return fail(400, { error: 'Requête invalide.', reservationId });
		}

		const result = await settleBalanceWithGiftCard({
			access,
			eventId: params.id,
			reservationId,
			actorId: locals.user.id,
			code
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
		return {
			giftCardSettlement: {
				reservationId,
				applied: result.applied,
				cardBalanceLeft: result.cardBalanceLeft,
				remainder: result.remainder,
				settled: result.settled
			}
		};
	},

	validateGiftCard: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		// Même permission que le règlement : on ne montre le solde d'une
		// carte qu'à qui peut l'encaisser.
		const access = await getStaffEventAccess(locals.user, params.id);
		if (!access.can('settle_balance')) {
			return fail(403, { error: "Vous n'avez pas la permission de régler un solde." });
		}

		const formData = await request.formData();
		const code = formData.get('code');
		if (typeof code !== 'string' || !code.trim()) {
			return fail(400, { error: 'Saisissez un code de carte cadeau.' });
		}

		const found = await findUsableGiftCard(code);
		if (!found.ok) {
			const messages = {
				unknown: 'Carte cadeau inconnue.',
				cancelled: 'Carte cadeau annulée.',
				expired: 'Carte cadeau expirée.',
				empty: 'Carte cadeau sans solde.'
			} as const;
			return fail(422, { error: messages[found.reason] });
		}
		return { giftCardBalance: found.card.balance };
	},

	move: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		// The Move permission is re-resolved on the server, never trusted
		// from the client.
		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		const toSeatingId = formData.get('toSeatingId');
		if (!access.can('move')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de déplacer une réservation.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string' || typeof toSeatingId !== 'string') {
			return fail(400, { error: 'Requête invalide.', reservationId });
		}

		const result = await moveReservation({
			access,
			eventId: params.id,
			reservationId,
			toSeatingId,
			actorId: locals.user.id,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
		return { moved: true, email: result.email };
	},

	undoSettleBalance: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (typeof reservationId !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}

		// The service decides who may: whoever has just settled it has a minute.
		const result = await undoSettleBalance({
			access,
			eventId: params.id,
			reservationId,
			actorId: locals.user.id,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
	},

	cancelReservation: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		// The cancel/refund permission is re-resolved on the server, never
		// trusted from the client.
		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (!access.can('cancel_refund')) {
			return fail(403, {
				error: "Vous n'avez pas la permission d'annuler une réservation.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}

		// cancelledBy guest: an amount in major units, comma accepted (0 allowed);
		// germinal: the whole refundable amount, whatever was sent.
		const cancelledBy = formData.get('cancelledBy') === 'germinal' ? 'germinal' : 'guest';
		let amount: number | undefined;
		if (cancelledBy === 'guest') {
			const parsed = parseAmountInput(formData.get('amount'));
			if ('error' in parsed) {
				return fail(400, {
					error:
						parsed.error === 'blank'
							? 'Indiquez le montant à rembourser (0 pour aucun remboursement)'
							: AMOUNT_REFUSAL,
					reservationId
				});
			}
			amount = parsed.cents;
		}

		const result = await cancelParty({
			access,
			eventId: params.id,
			reservationId,
			cancelledBy,
			amount,
			actorId: locals.user.id,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
		return { cancelReservation: true, reservationId, message: result.message, unfinished: result.unfinished };
	},

	refundReservation: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (!access.can('cancel_refund')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de rembourser une réservation.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}

		// In major units, comma accepted.
		const parsed = parseAmountInput(formData.get('amount'));
		if ('error' in parsed) {
			return fail(400, {
				error: parsed.error === 'blank' ? 'Indiquez le montant à rembourser.' : AMOUNT_REFUSAL,
				reservationId
			});
		}
		// A page opened before the refund could be told from its repetition does not send it.
		const refundableShown = Number(formData.get('refundableShown') || NaN);
		if (!Number.isInteger(refundableShown)) {
			return fail(400, { error: 'Cette page n’est plus à jour. Rechargez-la avant de rembourser.', reservationId });
		}

		const result = await refundParty({
			access,
			eventId: params.id,
			reservationId,
			amount: parsed.cents,
			refundableShown,
			actorId: locals.user.id,
		});
		if (!result.ok) {
			const { error, refundable, missing } = result;
			// Where what is left would go back: the sheet stays open on it.
			const { db } = await import('#lib/server/db/index.ts');
			const depositHeld = refundable === undefined ? undefined : (await depositPaid(db, reservationId)).held;
			return fail(422, { error, refundable, missing, depositHeld, reservationId });
		}
		return { refundReservation: true, reservationId, message: result.message };
	},

	// « Modifier le nombre » (issue 048) : change le nombre de personnes
	// d'une partie confirmée du Jour en cours. La permission et le Jour
	// sont revérifiés sur le serveur, jamais depuis le client ; un
	// remboursement du trop-perçu exige en plus cancel_refund.
	changeParty: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié' });

		const access = await getStaffEventAccess(locals.user, params.id);

		const formData = await request.formData();
		const reservationId = formData.get('reservationId');
		if (!access.can('change_party')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de modifier le nombre de personnes.",
				reservationId
			});
		}
		if (typeof reservationId !== 'string') {
			return fail(400, { error: 'Requête invalide.' });
		}

		const quantity = Number(formData.get('quantity'));
		if (!Number.isInteger(quantity) || quantity < 1) {
			return fail(400, { error: 'Nombre de personnes invalide.', reservationId });
		}

		// Le remboursement du trop-perçu, en euros dans la feuille, en
		// centimes ici — uniquement pour qui peut aussi annuler/rembourser.
		let refundAmount: number | undefined;
		if (access.can('cancel_refund')) {
			const parsed = parseAmountInput(formData.get('refundAmount'));
			if ('error' in parsed && parsed.error === 'invalid') {
				return fail(400, { error: AMOUNT_REFUSAL, reservationId });
			}
			if (!('error' in parsed)) refundAmount = parsed.cents;
		}

		const result = await changeParty({
			access,
			eventId: params.id,
			reservationId,
			quantity,
			refundAmount,
			actorId: locals.user.id,
		});
		if (!result.ok) return fail(422, { error: result.error, reservationId });
		return {
			changeParty: true,
			reservationId,
			message: partySizeChangedFr(result, 'staff'),
			unfinished: result.missing !== null
		};
	},

	// « Nouvelle réservation » (issue 040) : crée une invitation (un Comp)
	// sur une séance à venir de cet événement et envoie le billet par
	// email. La permission est revérifiée sur le serveur, jamais depuis le
	// client. Contrairement aux permissions d'invités, elle fonctionne
	// aussi hors d'un Jour : elle ne montre aucune donnée d'invité.
	invite: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.', invite: true });

		const access = await getStaffEventAccess(locals.user, params.id);
		if (!access.can('invite')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de créer une invitation.",
				invite: true
			});
		}

		const formData = await request.formData();
		const seatingId = formData.get('seatingId');
		// First and last name; a page cached before the split sends one name.
		const { firstName, lastName } = nameFromInput({
			firstName: formData.get('firstName')?.toString(),
			lastName: formData.get('lastName')?.toString(),
			name: formData.get('name')?.toString(),
		});
		const name = joinName(firstName, lastName);
		const email = formData.get('email')?.toString().trim();
		const phone = formData.get('phone')?.toString().trim();
		const quantity = parseInt(formData.get('quantity')?.toString() ?? '1', 10);
		if (typeof seatingId !== 'string' || !seatingId) {
			return fail(400, { error: 'Choisissez une séance.', invite: true });
		}
		if (!name) {
			return fail(400, { error: "Le prénom ou le nom de l'invité est requis.", invite: true });
		}
		if (firstName.length > 100 || lastName.length > 100) {
			return fail(400, { error: 'Le prénom et le nom font au plus 100 caractères.', invite: true });
		}
		if (!email || !email.includes('@')) {
			return fail(400, { error: 'Un email valide est requis : le billet est envoyé par email.', invite: true });
		}
		const wrongPhone = phoneProblem(phone ?? '');
		if (wrongPhone) {
			return fail(400, { error: wrongPhone, invite: true });
		}
		if (!Number.isInteger(quantity) || quantity < 1) {
			return fail(400, { error: 'Le nombre d\u2019invités doit être un entier positif.', invite: true });
		}

		// Même validation que l'action create de l'admin (/admin/reservations/new) :
		// la séance doit appartenir à cet événement, être publiée et à venir —
		// createCompReservation revérifie la publication et l'heure, mais pas
		// l'événement.
		const { db } = await import('#lib/server/db/index.ts');
		const { eventSessions, reservations } = await import('#lib/server/db/schema.ts');
		const { and, eq, gt } = await import('drizzle-orm');
		const [seating] = await db
			.select({ id: eventSessions.id })
			.from(eventSessions)
			.where(
				and(
					eq(eventSessions.id, seatingId),
					eq(eventSessions.eventId, params.id),
					eq(eventSessions.published, true),
					gt(eventSessions.startTime, new Date())
				)
			);
		if (!seating) {
			return fail(422, { error: 'Séance introuvable pour cet événement.', invite: true });
		}

		// Sent again because the first answer never came: the attempt's id is the
		// invitation's own, so it exists already, and its ticket has left once.
		const attempt = formData.get('attempt')?.toString();
		const id = attempt && isUuid(attempt) ? attempt : undefined;
		const [made] = id
			? await db
					.select({
						sessionId: reservations.eventSessionId,
						email: reservations.guestEmail,
						name: reservations.guestName,
						quantity: reservations.quantity,
					})
					.from(reservations)
					.where(eq(reservations.id, id))
			: [];
		if (made) {
			const same =
				made.sessionId === seatingId && made.email === email && made.name === name && made.quantity === quantity;
			if (same) return { invited: true, message: `Invitation créée pour ${name}` };
			return fail(422, { error: 'L’invitation est déjà partie, sans vos derniers changements.', invite: true });
		}

		try {
			const { createCompReservation } = await import('#lib/server/services/reservations.ts');
			const result = await createCompReservation({
				id,
				sessionId: seatingId,
				email,
				firstName,
				lastName,
				phone: phone || undefined,
				quantity,
				// Le billet part par email ; pas d'option SMS depuis le portail.
				notificationPreference: 'email',
				locale: formData.get('locale') === 'en' ? 'en' : 'fr'
			});
			await recordAuditLog({
				adminId: locals.user.id,
				action: 'reservation.invite',
				entityType: 'reservation',
				entityId: result.reservation.id,
				metadata: {
					seatingId,
					quantity,
					name,
					// Issue 045 : l'invitation a pu dépasser la capacité.
					overflowSeats: result.overflowSeats
				}
			});
			// Issue 045 : la séance complète n'empêche plus l'invitation ; le
			// dépassement est signalé.
			const overflowSuffix =
				result.overflowSeats > 0
					? `, ${result.overflowSeats} place${result.overflowSeats > 1 ? 's' : ''} au-delà de la capacité`
					: '';
			return { invited: true, message: `Invitation créée pour ${name}${overflowSuffix}` };
		} catch (err) {
			return fail(422, {
				error: err instanceof Error ? err.message : 'Échec de la création de l\u2019invitation.',
				invite: true
			});
		}
	},

	// « Fermé aux réservations » (issue 039) : ferme une ou plusieurs
	// séances aux réservations en ligne. La permission est revérifiée sur
	// le serveur, jamais depuis le client.
	closeBookings: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.', closeBookingsForm: true });

		const access = await getStaffEventAccess(locals.user, params.id);
		if (!access.can('close_bookings')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de fermer aux réservations.",
				closeBookingsForm: true
			});
		}

		const formData = await request.formData();
		const seatingIds = formData
			.getAll('seatingId')
			.filter((v): v is string => typeof v === 'string' && v !== '');

		const result = await setSeatingBookingsClosed({
			eventId: params.id,
			seatingIds,
			closed: true,
			actorId: locals.user.id,
			day: access.day,
			admin: locals.user.role === 'admin'
		});
		if (!result.ok) return fail(422, { error: result.error, closeBookingsForm: true });
		if (result.written.length > 0) {
			await recordAuditLog({
				adminId: locals.user.id,
				action: 'seating.close_bookings',
				entityType: 'session',
				entityId: result.written[0],
				metadata: { seatingIds: result.written }
			});
		}
		// What « Rouvrir » takes back: these Seatings, closed at this instant.
		return { bookingsClosed: true, closed: result.written, closedAt: result.at.toISOString() };
	},

	reopenBookings: async ({ request, locals, params }) => {
		if (!locals.user) return fail(401, { error: 'Non authentifié.', closeBookingsForm: true });

		const access = await getStaffEventAccess(locals.user, params.id);
		if (!access.can('close_bookings')) {
			return fail(403, {
				error: "Vous n'avez pas la permission de rouvrir les réservations.",
				closeBookingsForm: true
			});
		}

		const formData = await request.formData();
		const seatingIds = formData
			.getAll('seatingId')
			.filter((v): v is string => typeof v === 'string' && v !== '');
		const closedAt = formData.get('closedAt');
		if (seatingIds.length === 0 || (closedAt !== null && Number.isNaN(Date.parse(String(closedAt))))) {
			return fail(400, { error: 'Requête invalide.', closeBookingsForm: true });
		}

		const result = await setSeatingBookingsClosed({
			eventId: params.id,
			seatingIds,
			closed: false,
			actorId: locals.user.id,
			day: access.day,
			admin: locals.user.role === 'admin',
			closedAt: closedAt === null ? undefined : new Date(String(closedAt))
		});
		if (!result.ok) return fail(422, { error: result.error, closeBookingsForm: true });
		if (result.written.length > 0) {
			await recordAuditLog({
				adminId: locals.user.id,
				action: 'seating.reopen_bookings',
				entityType: 'session',
				entityId: result.written[0],
				metadata: { seatingIds: result.written }
			});
		}
		return { bookingsReopened: true, reopened: result.written };
	},
};

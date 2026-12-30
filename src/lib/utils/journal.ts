/**
 * What a line of the Journal says. No database here: the server reads the names a page
 * of lines needs (`journalRefs`), then asks for one sentence per line (`journalSentence`).
 *
 * A line holds ids and values, not names: those are read when the page opens, so that they
 * go with the data they come from. A line may be years old: whatever its `metadata` lacks
 * is left out of the sentence, never shown as « undefined ».
 */
import { emailKindFr } from './email-kinds.ts';
import { formatCurrency } from './currency.ts';
import { VISIBILITY_LABELS, type Visibility } from './event-access.ts';
import { hourOf, PARIS, shortDate } from './french-dates.ts';

export interface JournalLine {
	action: string;
	entityType: string;
	entityId: string | null;
	metadata: unknown;
	/** When it was written. */
	at: string;
}

export interface ReservationName {
	name: string;
	erased: boolean;
	currency: string;
	eventId: string;
	eventTitle: string;
	start: string;
	timeZone: string;
}

export interface SeatingName {
	eventId: string;
	eventTitle: string;
	start: string;
	timeZone: string;
}

/** What still exists, by id. What is not here is gone. */
export interface JournalNames {
	reservations: Map<string, ReservationName>;
	seatings: Map<string, SeatingName>;
	events: Map<string, string>;
	giftCards: Set<string>;
	roles: Map<string, string>;
	/** The accounts of the team that a line is about. */
	users: Map<string, string>;
	/** The name of who asked. */
	demandes: Map<string, string>;
	/** By the id the Journal knows a Client by: a hash of their address. */
	clients: Map<string, { key: string; name: string }>;
}

export const noNames = (): JournalNames => ({
	reservations: new Map(),
	seatings: new Map(),
	events: new Map(),
	giftCards: new Set(),
	roles: new Map(),
	users: new Map(),
	demandes: new Map(),
	clients: new Map(),
});

/** A piece of a sentence; with an address when it leads to what it names. */
export interface Part {
	text: string;
	href?: string;
}

/** A line as the page shows it. */
export interface JournalEntry {
	id: string;
	at: string;
	/** Who did it. */
	by: string;
	sentence: Part[];
}

export const sentenceText = (parts: Part[]) => parts.map((part) => part.text).join('');

export const UNKNOWN_ACTION = 'Autre action';
/** What the erasure of a guest leaves where their name was. */
const ANONYMISED_NAME = 'Anonymised';
const ERASED = 'Client effacé';

export const JOURNAL_TYPES = [
	{ value: 'reservations', label: 'Réservations' },
	{ value: 'argent', label: 'Argent' },
	{ value: 'arrivees', label: 'Arrivées' },
	{ value: 'evenements', label: 'Événements' },
	{ value: 'comptes', label: 'Comptes et rôles' },
	{ value: 'parametres', label: 'Paramètres' },
	{ value: 'site', label: 'Site' },
] as const;

export type JournalType = (typeof JOURNAL_TYPES)[number]['value'];

/** `settings.update` is not here: its `field` says whether it is the site or a setting. */
export const TYPE_OF_ACTION: Record<string, JournalType> = {
	'reservation.cancel': 'reservations',
	'reservation.moved': 'reservations',
	'reservation.change_guests': 'reservations',
	'reservation.change_extras': 'reservations',
	'reservation.details_corrected': 'reservations',
	'reservation.ticket_sent': 'reservations',
	'email.sent_again': 'reservations',
	'email.settled': 'reservations',
	'email.deleted': 'reservations',
	'reservation.invite': 'reservations',
	'reservation.remove': 'reservations',
	'guest.notes.update': 'reservations',
	'guest.erase': 'reservations',
	'reservation.refund': 'argent',
	'reservation.refund_failed': 'argent',
	'reservation.given_otherwise': 'argent',
	'reservation.refund_given_otherwise': 'argent',
	'reservation.refund_dropped': 'argent',
	'reservation.refunded_by_stripe': 'argent',
	'payment.read_again': 'argent',
	'reservation.balance_settled': 'argent',
	'reservation.balance_settled_undo': 'argent',
	'reservation.balance_gift_card_redeemed': 'argent',
	'gift_card.issue': 'argent',
	'gift_card.cancel': 'argent',
	'gift_card.extend': 'argent',
	'gift_card.resend': 'argent',
	'check_in.create': 'arrivees',
	'check_in.undo': 'arrivees',
	'walk_in.create': 'arrivees',
	'comp.create': 'arrivees',
	'event.delete': 'evenements',
	'event.duplicate': 'evenements',
	'session.delete': 'evenements',
	'talent.delete': 'evenements',
	'seating.close_bookings': 'evenements',
	'seating.reopen_bookings': 'evenements',
	'event.publication': 'evenements',
	'event.spotlight': 'evenements',
	'event.portfolio': 'evenements',
	'event.prices': 'evenements',
	'event.seats': 'evenements',
	'event.extra_price': 'evenements',
	'event_staff.assign': 'comptes',
	'event_staff.change_role': 'comptes',
	'event_staff.adjust': 'comptes',
	'event_staff.remove': 'comptes',
	// With the prices of an Event: a code is set in its editor.
	'promo_code.create': 'evenements',
	'promo_code.deactivate': 'evenements',
	'promo_code.reactivate': 'evenements',
	'account.create': 'comptes',
	'account.update': 'comptes',
	'account.deactivate': 'comptes',
	'account.reactivate': 'comptes',
	'account.link': 'comptes',
	'demande.create_event': 'evenements',
	'demande.update': 'site',
	'staff_role.create': 'comptes',
	'staff_role.update': 'comptes',
	'staff_role.archive': 'comptes',
	'staff_role.restore': 'comptes',
	'staff_role.delete': 'comptes',
};

/** The settings that change what a visitor sees. */
export const SITE_SETTING_FIELDS = ['maintenanceMode', 'heroImage', 'heroVideo'];

type Meta = Record<string, unknown>;

const metaOf = (line: JournalLine): Meta =>
	line.metadata && typeof line.metadata === 'object' ? (line.metadata as Meta) : {};
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const amount = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []);
const object = (value: unknown): Meta => (value && typeof value === 'object' ? (value as Meta) : {});

/** The ids of everything the lines name, one list per kind. */
export function journalRefs(lines: JournalLine[]) {
	const refs = {
		reservations: new Set<string>(),
		seatings: new Set<string>(),
		events: new Set<string>(),
		giftCards: new Set<string>(),
		roles: new Set<string>(),
		users: new Set<string>(),
		demandes: new Set<string>(),
		clients: new Set<string>(),
	};
	const add = (set: Set<string>, value: unknown) => {
		const id = text(value);
		if (id) set.add(id);
	};
	for (const line of lines) {
		const meta = metaOf(line);
		const of: Record<string, Set<string>> = {
			reservation: refs.reservations,
			session: refs.seatings,
			event: refs.events,
			gift_card: refs.giftCards,
			staff_role: refs.roles,
			user: refs.users,
			contact_submission: refs.demandes,
			guest: refs.clients,
		};
		if (Object.hasOwn(of, line.entityType)) add(of[line.entityType], line.entityId);
		// An arrival is about its Reservation.
		add(refs.reservations, meta.reservationId);
		for (const id of [meta.fromSeatingId, meta.toSeatingId, ...texts(meta.seatingIds)]) add(refs.seatings, id);
		add(refs.events, meta.eventId);
		add(refs.events, meta.sourceId);
		add(refs.events, meta.replacedEventId);
		add(refs.users, meta.userId);
	}
	return refs;
}

const elided = (name: string) => (/^[aàâäeéèêëiîïoôöuùûüh]/i.test(name) ? `d’${name}` : `de ${name}`);
const people = (count: number) => `${count} ${count === 1 ? 'personne' : 'personnes'}`;

const eventPart = (id: string, title: string): Part => ({ text: title, href: `/admin/events/${id}` });

/** The day is said only when it is not the day of the line: then the hour alone would mislead. */
function seatingHour(seating: { start: string; timeZone: string }, at: string) {
	const day = shortDate(seating.start, seating.timeZone);
	return day === shortDate(at, seating.timeZone)
		? hourOf(seating.start, seating.timeZone)
		: `${hourOf(seating.start, seating.timeZone)} le ${day}`;
}

/** Several Seatings of one other day: that day is said once, after their hours. */
function seatingHours(seatings: { start: string; timeZone: string }[], at: string) {
	const days = new Set(seatings.map((seating) => shortDate(seating.start, seating.timeZone)));
	const [day] = days;
	if (days.size > 1 || day === shortDate(at, seatings[0].timeZone)) {
		return seatings.map((seating) => seatingHour(seating, at)).join(', ');
	}
	return `${seatings.map((seating) => hourOf(seating.start, seating.timeZone)).join(', ')} le ${day}`;
}

/**
 * One side of a Move, as its line keeps it: the hour it had then, on the Event's clock. An older
 * line has the Seating's id only, and its hour is read from the Seating as it is today.
 */
function movedSide(kept: unknown, seatingId: unknown, names: JournalNames) {
	if (kept === undefined) return names.seatings.get(text(seatingId) ?? '');
	const { start, timeZone } = object(kept);
	if (typeof start !== 'string' || typeof timeZone !== 'string' || Number.isNaN(Date.parse(start))) return undefined;
	try {
		// Throws on a zone that is none.
		new Intl.DateTimeFormat('fr-FR', { timeZone });
	} catch {
		return undefined;
	}
	return { start, timeZone };
}

/** The two hours of a Move. A day that both share is said once. */
function movedHours(from: { start: string; timeZone: string }, to: { start: string; timeZone: string }, at: string) {
	const day = shortDate(to.start, to.timeZone);
	if (shortDate(from.start, from.timeZone) !== day) return `de ${seatingHour(from, at)} à ${seatingHour(to, at)}`;
	const said = day === shortDate(at, to.timeZone) ? '' : ` le ${day}`;
	return `de ${hourOf(from.start, from.timeZone)} à ${hourOf(to.start, to.timeZone)}${said}`;
}

const when = (start: string, timeZone: string) => `${shortDate(start, timeZone)}, ${hourOf(start, timeZone)}`;

/** The Reservation of a line: by the name of its Client, or what is left of it. */
function subjectOf(line: JournalLine, names: JournalNames) {
	const meta = metaOf(line);
	const id = text(meta.reservationId) ?? (line.entityType === 'reservation' ? line.entityId : null);
	const found = id ? names.reservations.get(id) : undefined;
	if (!found) {
		// Lines written before held the name, until the guest is erased.
		const kept = text(meta.guestName) ?? text(meta.name);
		const who = kept ? ` (${kept === ANONYMISED_NAME ? ERASED : kept})` : '';
		return { id, found, part: { text: `Réservation supprimée${who}` } as Part };
	}
	const label = found.erased
		? `Réservation (${ERASED})`
		: found.name
			? `Réservation ${elided(found.name)}`
			: 'Réservation sans nom';
	return { id, found, part: { text: label, href: `/admin/reservations/${id}` } as Part };
}

type Subject = ReturnType<typeof subjectOf>;

/** « Réservation d’Alice annulée » ; once it is gone, « Réservation supprimée : annulée ». */
const did = (subject: Subject, what: string): Part[] => [subject.part, { text: `${subject.found ? ' ' : ' : '}${what}` }];
const noted = (subject: Subject, what: string): Part[] => [subject.part, { text: ` : ${what}` }];
const labelled = (label: string, subject: Subject, more = ''): Part[] => [
	{ text: `${label} : ` },
	subject.part,
	...(more ? [{ text: more }] : []),
];

const CORRECTED: Record<string, string> = { name: 'nom', email: 'email', phone: 'téléphone', allergy: 'allergies' };
const WAYS: Record<string, string> = { email: 'email', sms: 'SMS' };
/** What Stripe's answer did of a payment that an Admin asked about again. */
const READ_AGAIN: Record<string, string> = { refunded: 'remboursé, il est arrivé trop tard', noted: 'noté comme reçu' };
const DEMANDE_STATUS: Record<string, string> = {
	new: 'Nouvelle',
	discussing: 'En discussion',
	quote_sent: 'Devis envoyé',
	confirmed: 'Confirmée',
	lost: 'Perdue',
};
const ROLE_DID: Record<string, string> = {
	'staff_role.create': 'créé',
	'staff_role.update': 'modifié',
	'staff_role.archive': 'archivé',
	'staff_role.restore': 'restauré',
	'staff_role.delete': 'supprimé',
};
const REMOVED_PARTY: Record<string, [string, string]> = {
	walk_in: ['Walk-in de', 'retiré'],
	comp: ['invitation de', 'retirée'],
};

/** What happened to a Reservation; null for an action that is not one of these. */
function aboutReservation(line: JournalLine, names: JournalNames): Part[] | null {
	const meta = metaOf(line);
	const subject = subjectOf(line, names);
	const currency = subject.found?.currency ?? text(meta.currency) ?? 'EUR';
	const money = (cents: unknown) => formatCurrency(amount(cents), currency, 'fr-FR');
	const list = (...items: (string | false)[]) => items.filter(Boolean).join(', ');
	const more = (...items: (string | false)[]) => (items.some(Boolean) ? `, ${list(...items)}` : '');

	switch (line.action) {
		case 'reservation.cancel':
			return did(
				subject,
				`annulée${meta.cancelledBy === 'guest' && meta.by !== 'guest' ? ' à la demande du client' : ''}${more(
					amount(meta.appliedAmount) > 0 && `remboursement de ${money(meta.appliedAmount)} décidé`,
					amount(meta.owedOtherwise) > 0 && `${money(meta.owedOtherwise)} à rendre autrement`,
					amount(meta.missing) > 0 && `${money(meta.missing)} de remboursement non abouti`
				)}`
			);
		case 'reservation.moved': {
			const from = movedSide(meta.from, meta.fromSeatingId, names);
			const to = movedSide(meta.to, meta.toSeatingId, names);
			return did(subject, from && to ? `déplacée ${movedHours(from, to, line.at)}` : 'déplacée vers une autre séance');
		}
		case 'reservation.change_guests': {
			const before = amount(object(meta.before).quantity);
			const after = amount(object(meta.after).quantity);
			const change = before && after ? `passée de ${before} à ${people(after)}` : 'modifiée : nombre de personnes';
			return did(
				subject,
				`${change}${more(
					amount(meta.refundAmount) > 0 && `${money(meta.refundAmount)} remboursés`,
					amount(meta.giftCardAmount) > 0 && `${money(meta.giftCardAmount)} rendus sur la carte cadeau`,
					amount(meta.missing) > 0 && `${money(meta.missing)} de remboursement non abouti`
				)}`
			);
		}
		case 'reservation.change_extras': {
			const before = object(meta.before).total;
			const after = object(meta.after).total;
			const total =
				typeof before === 'number' && typeof after === 'number' && before !== after
					? `, total ${money(before)} → ${money(after)}`
					: '';
			return noted(subject, `Extras modifiés${total}`);
		}
		case 'reservation.details_corrected': {
			const changed = texts(meta.changed).map((kind) => CORRECTED[kind] ?? 'autre information');
			return noted(subject, `informations du client modifiées${changed.length ? ` (${changed.join(', ')})` : ''}`);
		}
		case 'reservation.ticket_sent': {
			const ways = texts(meta.ways).flatMap((way) => (WAYS[way] ? [WAYS[way]] : []));
			return noted(subject, `billet renvoyé${ways.length ? ` par ${ways.join(' et ')}` : ''}`);
		}
		case 'payment.read_again':
			return noted(subject, `paiement relu chez Stripe : ${READ_AGAIN[text(meta.outcome) ?? ''] ?? 'réservation confirmée'}`);
		case 'reservation.invite':
			return labelled('Nouvelle invitation (offerte)', subject, more(amount(meta.quantity) > 0 && people(amount(meta.quantity))));
		case 'comp.create':
			return labelled('Invité déjà sur place (offert)', subject, more(amount(meta.quantity) > 0 && people(amount(meta.quantity))));
		case 'walk_in.create':
			return labelled('Walk-in ajouté', subject, more(amount(meta.quantity) > 0 && people(amount(meta.quantity))));
		case 'reservation.remove': {
			const [party, removed] = REMOVED_PARTY[text(meta.origin) ?? ''] ?? ['groupe de', 'retiré'];
			const count = amount(meta.quantity);
			return noted(subject, count ? `${party} ${people(count)} ${removed}` : 'retiré');
		}
		case 'reservation.refund':
			return amount(meta.amount) > 0
				? noted(
						subject,
						`${money(meta.amount)} remboursés${
							amount(meta.giftCardAmount) > 0 ? `, dont ${money(meta.giftCardAmount)} sur la carte cadeau` : ''
						}`
					)
				: did(subject, 'remboursée');
		case 'reservation.refund_failed':
			if (amount(meta.owedOtherwise) > 0) return noted(subject, `${money(meta.owedOtherwise)} à rendre autrement`);
			return noted(
				subject,
				amount(meta.missing) > 0
					? `remboursement de ${money(meta.missing)} ${meta.unanswered ? 'resté sans réponse de Stripe' : 'non abouti'}`
					: 'remboursement non abouti'
			);
		case 'reservation.given_otherwise':
			return noted(subject, amount(meta.amount) > 0 ? `${money(meta.amount)} rendus autrement` : 'montant rendu autrement');
		case 'reservation.refund_given_otherwise':
			return noted(
				subject,
				`remboursement refusé${amount(meta.amount) > 0 ? ` de ${money(meta.amount)}` : ''}, rendu autrement`
			);
		case 'reservation.refund_dropped':
			return noted(subject, `plus rien à rendre${amount(meta.amount) > 0 ? ` (${money(meta.amount)})` : ''}`);
		case 'reservation.refunded_by_stripe':
			return noted(
				subject,
				amount(meta.amount) > 0 ? `${money(meta.amount)} déjà remboursés par Stripe` : 'déjà remboursée par Stripe'
			);
		case 'reservation.balance_settled':
			return noted(
				subject,
				meta.applied !== undefined
					? `Solde réglé par carte cadeau (${money(meta.applied)})`
					: `Solde réglé${amount(meta.collected) > 0 ? ` (${money(meta.collected)})` : ''}`
			);
		case 'reservation.balance_gift_card_redeemed':
			return noted(
				subject,
				`${amount(meta.applied) > 0 ? `${money(meta.applied)} payés par carte cadeau` : 'carte cadeau utilisée'}${more(
					amount(meta.remainder) > 0 && `Reste à régler ${money(meta.remainder)}`
				)}`
			);
		case 'reservation.balance_settled_undo':
			return noted(
				subject,
				`règlement du solde annulé${amount(meta.collected) > 0 ? ` (${money(meta.collected)})` : ''}${more(
					amount(meta.giftCardCreditedBack) > 0 && `${money(meta.giftCardCreditedBack)} rendus sur la carte cadeau`
				)}`
			);
		case 'check_in.create': {
			const guests = amount(meta.guests);
			const recorded = text(meta.recordedAt);
			const zone = subject.found?.timeZone;
			return noted(
				subject,
				`Arrivée${guests ? ` de ${people(guests)}` : ''}${recorded && zone ? ` à ${hourOf(recorded, zone)}` : ''}`
			);
		}
		case 'check_in.undo':
			return noted(subject, 'Arrivée annulée');
		default:
			return null;
	}
}

/** Which Event, and for which Seating: what tells one Reservation of a Client from another. */
function reservationTail(line: JournalLine, names: JournalNames): Part[] {
	const meta = metaOf(line);
	const { found } = subjectOf(line, names);
	if (found) {
		const event = eventPart(found.eventId, found.eventTitle);
		// A Move says its two hours already.
		if (line.action === 'reservation.moved') return [{ text: ' · ' }, event];
		return [{ text: ' · ' }, event, { text: `, ${when(found.start, found.timeZone)}` }];
	}
	const eventId = text(meta.eventId);
	const title = eventId ? names.events.get(eventId) : undefined;
	if (!eventId || !title) return [];
	const seating = names.seatings.get(text(meta.seatingId) ?? '');
	const start = text(meta.seatingStart);
	return [
		{ text: ' · ' },
		eventPart(eventId, title),
		...(seating && start ? [{ text: `, ${when(start, seating.timeZone)}` }] : []),
	];
}

function bookings(line: JournalLine, names: JournalNames): Part[] {
	const ids = texts(metaOf(line).seatingIds);
	const seatings = (ids.length ? ids : [line.entityId ?? ''])
		.flatMap((id) => names.seatings.get(id) ?? [])
		.sort((a, b) => a.start.localeCompare(b.start));
	const done = line.action === 'seating.close_bookings' ? 'fermé' : 'rouvert';
	if (seatings.length === 0) return [{ text: `Séance supprimée : ${done}e aux réservations` }];
	const { eventId, eventTitle } = seatings[0];
	return [
		eventPart(eventId, eventTitle),
		{ text: ` ${done} aux réservations · ${seatingHours(seatings, line.at)}` },
	];
}

function setting(line: JournalLine): string {
	const { field, enabled, cleared, before, after } = metaOf(line);
	switch (field) {
		case 'maintenanceMode':
			if (typeof enabled !== 'boolean') return 'Fermeture du site modifiée';
			return enabled ? 'Site fermé au public' : 'Site ouvert au public';
		case 'giftCardsEnabled':
			if (typeof enabled !== 'boolean') return 'Vente de cartes cadeaux modifiée';
			return enabled ? 'Vente de cartes cadeaux reprise' : 'Vente de cartes cadeaux arrêtée';
		case 'senderEmail':
			return text(before) && text(after) ? `Adresse expéditeur : ${before} → ${after}` : 'Adresse expéditeur modifiée';
		case 'heroImage':
			return cleared ? 'Photo d’accueil retirée' : 'Photo d’accueil modifiée';
		case 'heroVideo':
			return cleared ? 'Vidéo d’accueil retirée' : 'Vidéo d’accueil modifiée';
		default:
			return 'Paramètres modifiés';
	}
}

const visibilityLabel = (value: unknown): string | null =>
	Object.hasOwn(VISIBILITY_LABELS, String(value)) ? VISIBILITY_LABELS[String(value) as Visibility] : null;

/** « 85,00 € → 95,00 € » ; nothing when the line does not hold both. */
function priceChange(value: unknown): string | null {
	const { before, after } = object(value);
	const price = (side: unknown) => {
		const { amount: cents, currency } = object(side);
		if (cents === null) return 'aucun';
		return typeof cents === 'number' && text(currency) ? formatCurrency(cents, String(currency), 'fr-FR') : null;
	};
	const [from, to] = [price(before), price(after)];
	return from && to ? `${from} → ${to}` : null;
}

function seatChange(value: unknown): string | null {
	const { before, after } = object(value);
	const places = (side: unknown) => (side === null ? 'sans limite' : typeof side === 'number' ? String(side) : null);
	const [from, to] = [places(before), places(after)];
	return from && to ? `${from} → ${to}` : null;
}

/** Which Seatings a change of prices or of places reached: its hour when it is one, else how many. */
function reached(line: JournalLine, names: JournalNames): string {
	const ids = texts(metaOf(line).seatingIds);
	if (ids.length > 1) return ` · ${ids.length} séances`;
	const seating = ids.length ? names.seatings.get(ids[0]) : undefined;
	return seating ? ` · ${when(seating.start, seating.timeZone)}` : '';
}

/** What is done to an Event: its title, then what changed. */
function aboutEvent(line: JournalLine, names: JournalNames): Part[] | null {
	const meta = metaOf(line);
	const event = (key: unknown): Part => {
		const id = text(key) ?? '';
		const title = names.events.get(id);
		return title === undefined ? { text: 'Événement supprimé' } : eventPart(id, title);
	};
	const subject = event(line.entityId);
	const said = (what: string): Part[] => [subject, { text: what }];
	const changes = (label: string, of: (change: unknown) => string | null, unknown: string) => {
		const list = (Array.isArray(meta.changes) ? meta.changes : []).flatMap((change) => of(change) ?? []);
		return said(list.length ? ` : ${label} ${list.join(', ')}${reached(line, names)}` : ` : ${unknown}`);
	};
	// « Rôle « Salle » donné à Marc Duval · Table d’hiver »
	const person = names.users.get(text(meta.userId) ?? '');
	const role = text(meta.role) ? `Rôle « ${meta.role} »` : 'Rôle';
	const on = (what: string): Part[] => [{ text: `${what} · ` }, subject];
	const to = person ? `à ${person}` : 'à un compte supprimé';

	switch (line.action) {
		case 'event.publication': {
			const after = visibilityLabel(meta.after);
			const before = visibilityLabel(meta.before);
			if (!after) return said(' : publication modifiée');
			// No « before »: the Event was created this way.
			if (meta.before === null) return said(` créé : ${after}`);
			return said(before ? ` : ${before} → ${after}` : ` : ${after}`);
		}
		case 'event.spotlight': {
			if (typeof meta.enabled !== 'boolean') return said(' : « À la une » modifié');
			if (!meta.enabled) return said(' retiré de la une');
			return text(meta.replacedEventId)
				? [subject, { text: ' mis à la une, à la place de : ' }, event(meta.replacedEventId)]
				: said(' mis à la une');
		}
		case 'event.portfolio':
			if (typeof meta.enabled !== 'boolean') return said(' : Portfolio modifié');
			return said(meta.enabled ? ' ajouté au Portfolio' : ' retiré du Portfolio');
		case 'event.prices':
			return changes('prix', priceChange, 'prix modifiés');
		case 'event.seats':
			return changes('places', seatChange, 'places modifiées');
		case 'event.extra_price': {
			const name = text(meta.name);
			const extra = name ? `de l’extra « ${name} »` : 'd’un extra';
			const change = priceChange({
				before: { amount: meta.before, currency: meta.currency },
				after: { amount: meta.after, currency: meta.currency },
			});
			return said(change ? ` : prix ${extra} ${change}` : ` : prix ${extra} modifié`);
		}
		case 'event_staff.assign':
			return on(`${role} donné ${to}`);
		case 'event_staff.change_role': {
			const { before, after } = object(meta.role);
			const change = text(before) && text(after) ? ` : ${before} → ${after}` : '';
			return on(`Rôle ${person ? elided(person) : 'd’un compte supprimé'} changé${change}`);
		}
		case 'event_staff.adjust':
			return on(`Droits ${person ? elided(person) : 'd’un compte supprimé'} ajustés`);
		case 'event_staff.remove':
			return on(`${role} retiré ${to}`);
		default:
			return null;
	}
}

/** « −10 % », « −15,00 € » ; nothing when the line does not say it. */
function reduction(meta: Meta): string | null {
	const { discountType, discountValue, currency } = meta;
	if (typeof discountValue !== 'number') return null;
	if (discountType === 'percent') return `−${discountValue}\u00a0%`;
	if (discountType !== 'amount') return null;
	return `−${formatCurrency(discountValue, text(currency) ?? 'EUR', 'fr-FR')}`;
}

const CORRECTED_ON_ACCOUNT: Record<string, string> = { name: 'nom', email: 'email', phone: 'téléphone' };
const ACCOUNT_ROLE: Record<string, string> = { staff: 'Staff', admin: 'Admin' };
const ACCOUNT_DID: Record<string, string> = {
	'account.create': 'créé',
	'account.update': 'changé',
	'account.deactivate': 'désactivé',
	'account.reactivate': 'réactivé',
};

/** What is done to an account of the team. The name is the one it has today. */
function aboutAccount(line: JournalLine, names: JournalNames): Part[] | null {
	if (line.action !== 'account.link' && !Object.hasOwn(ACCOUNT_DID, line.action)) return null;
	const meta = metaOf(line);
	const role = Object.hasOwn(ACCOUNT_ROLE, String(meta.role)) ? String(meta.role) : null;
	const name = names.users.get(line.entityId ?? '');
	const person: Part =
		name === undefined
			? { text: 'un compte supprimé' }
			: { text: name, href: role ? `/admin/team?onglet=${role}` : '/admin/team' };

	if (line.action === 'account.link') {
		const sent =
			meta.kind === 'invitation'
				? 'Invitation renvoyée'
				: meta.kind === 'password'
					? 'Lien pour un nouveau mot de passe envoyé'
					: 'Lien envoyé';
		return [{ text: `${sent} à ` }, person];
	}

	const changed = texts(meta.changed).flatMap((key) => (Object.hasOwn(CORRECTED_ON_ACCOUNT, key) ? CORRECTED_ON_ACCOUNT[key] : []));
	const what = changed.length ? ` : ${changed.join(', ')}` : '';
	const account = role ? `Compte ${ACCOUNT_ROLE[role]}` : 'Compte';
	const done = ACCOUNT_DID[line.action];
	if (name === undefined) return [{ text: `${account} ${done} (` }, person, { text: `)${what}` }];
	// « Compte Staff de Marc Duval désactivé »
	const of = elided(name).slice(0, -name.length);
	return [{ text: `${account} ${of}` }, person, { text: ` ${done}${what}` }];
}

/** Everything that is not about one Reservation. */
function aboutTheRest(line: JournalLine, names: JournalNames): Part[] | null {
	const meta = metaOf(line);
	const id = line.entityId ?? '';
	const card = (): Part => {
		const code = text(meta.code);
		const label = `Carte cadeau${code ? ` ${code}` : ''}`;
		return names.giftCards.has(id)
			? { text: label, href: `/admin/cartes-cadeaux/${id}` }
			: { text: `${label} (supprimée)` };
	};
	const euros = (cents: unknown) => formatCurrency(amount(cents), 'EUR', 'fr-FR');
	const demande = (): Part => {
		const name = names.demandes.get(id);
		return name === undefined
			? { text: 'Demande supprimée' }
			: { text: `Demande ${elided(name)}`, href: `/admin/demandes/${id}` };
	};
	const event = (eventId: unknown): Part => {
		const key = text(eventId) ?? '';
		const title = names.events.get(key);
		return title === undefined ? { text: 'Événement supprimé' } : eventPart(key, title);
	};

	switch (line.action) {
		case 'promo_code.create':
		case 'promo_code.deactivate':
		case 'promo_code.reactivate': {
			const code = text(meta.code);
			const off = line.action === 'promo_code.create' ? reduction(meta) : null;
			const done = { 'promo_code.create': 'créé', 'promo_code.deactivate': 'désactivé', 'promo_code.reactivate': 'réactivé' }[line.action];
			const what = `Code promo${code ? ` ${code}` : ''} ${done}${off ? ` (${off})` : ''}`;
			return [{ text: `${what} · ` }, event(meta.eventId)];
		}
		case 'gift_card.issue':
			return [card(), { text: ` émise${amount(meta.amount) > 0 ? ` (${euros(meta.amount)})` : ''}` }];
		case 'gift_card.cancel':
			return [card(), { text: ` annulée${typeof meta.balance === 'number' ? ` (solde ${euros(meta.balance)})` : ''}` }];
		case 'gift_card.extend': {
			const until = text(meta.expiresAt);
			const done = meta.shortened === true ? 'raccourcie' : 'prolongée';
			return [card(), { text: ` ${done}${until ? ` jusqu’au ${shortDate(until, PARIS)}` : ''}` }];
		}
		case 'gift_card.resend': {
			const to = meta.to === 'buyer' ? 'à l’acheteur' : 'au destinataire';
			return [card(), { text: ` renvoyée par email ${to}${meta.addressChanged === true ? ', à une nouvelle adresse' : ''}` }];
		}
		case 'guest.notes.update': {
			const client = names.clients.get(id);
			return client
				? [{ text: 'Notes sur ' }, { text: client.name, href: `/admin/clients/${client.key}` }, { text: ' modifiées' }]
				: [{ text: `Notes d’un client modifiées (${ERASED})` }];
		}
		case 'guest.erase':
			return [{ text: `${ERASED} : ses données ont été supprimées` }];
		case 'event.delete':
			return [{ text: 'Événement supprimé' }];
		case 'event.duplicate':
			return names.events.has(id)
				? [event(id), { text: ' créé en dupliquant : ' }, event(meta.sourceId)]
				: [{ text: 'Événement supprimé depuis, créé en dupliquant : ' }, event(meta.sourceId)];
		case 'session.delete':
			return [{ text: 'Séance supprimée' }];
		case 'talent.delete':
			return [{ text: 'Talent supprimé' }];
		case 'seating.close_bookings':
		case 'seating.reopen_bookings':
			return bookings(line, names);
		case 'demande.create_event':
			return [demande(), { text: ' : événement créé · ' }, event(meta.eventId)];
		case 'demande.update': {
			const before = object(meta.before);
			const after = object(meta.after);
			const from = DEMANDE_STATUS[String(before.status)];
			const to = DEMANDE_STATUS[String(after.status)];
			const note = !before.hadNote && after.hadNote ? 'note ajoutée' : before.hadNote && !after.hadNote ? 'note retirée' : null;
			const changes = [from && to && from !== to ? `${from} → ${to}` : null, note].filter(Boolean);
			return [demande(), { text: ` : ${changes.join(', ') || 'note modifiée'}` }];
		}
		case 'email.sent_again':
		case 'email.settled': {
			const done =
				line.action === 'email.settled'
					? 'retiré de la liste des emails non partis, sans être renvoyé'
					: `renvoyé${meta.corrected === true ? ' à une adresse corrigée' : ''}`;
			const about = text(meta.reservationId) ? [{ text: ' · ' }, subjectOf(line, names).part] : [];
			return [{ text: `Email « ${emailKindFr(meta.kind)} » ${done}` }, ...about];
		}
		case 'email.deleted':
			return [{ text: `Email « ${emailKindFr(meta.kind)} » supprimé de la liste des emails` }];
		case 'settings.update':
			return [{ text: setting(line) }];
		case 'staff_role.create':
		case 'staff_role.update':
		case 'staff_role.archive':
		case 'staff_role.restore':
		case 'staff_role.delete': {
			const current = names.roles.get(id);
			// The name it had when this was done.
			const name = text(meta.name) ?? current;
			const label = name ? `Rôle « ${name} »` : 'Rôle';
			const role: Part =
				current !== undefined
					? { text: label, href: '/admin/team?onglet=roles' }
					: { text: line.action === 'staff_role.delete' ? label : `${label} (supprimé)` };
			return [role, { text: ` ${ROLE_DID[line.action]}` }];
		}
		default:
			return null;
	}
}

export function journalSentence(line: JournalLine, names: JournalNames): Part[] {
	const reservation = aboutReservation(line, names);
	if (reservation) return [...reservation, ...reservationTail(line, names)];
	return aboutEvent(line, names) ?? aboutAccount(line, names) ?? aboutTheRest(line, names) ?? [{ text: UNKNOWN_ACTION }];
}

/** « Par »: who, when no account of the team did it. */
export function actorWithoutAccount(metadata: unknown): 'Stripe' | 'Client' | 'Compte supprimé' {
	const { by, cancelledBy } = object(metadata);
	if (by === 'stripe') return 'Stripe';
	return by === 'guest' || cancelledBy === 'guest' ? 'Client' : 'Compte supprimé';
}

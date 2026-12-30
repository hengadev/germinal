// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
	journalSentence,
	noNames,
	sentenceText,
	actorWithoutAccount,
	TYPE_OF_ACTION,
	UNKNOWN_ACTION,
	type JournalLine,
	type JournalNames,
} from '../../../src/lib/utils/journal';

const ZONE = 'Europe/Paris';
const AT = '2030-12-25T10:00:00.000Z';

const line = (action: string, metadata: unknown = null, rest: Partial<JournalLine> = {}): JournalLine => ({
	action,
	entityType: action.startsWith('reservation.') ? 'reservation' : 'other',
	entityId: 'r1',
	metadata,
	at: AT,
	...rest,
});

function names(): JournalNames {
	const found = noNames();
	const event = { eventId: 'e1', eventTitle: 'Table d’hiver', timeZone: ZONE };
	found.reservations.set('r1', { ...event, name: 'Alice Fontaine', erased: false, currency: 'EUR', start: '2030-12-25T18:00:00.000Z' });
	found.reservations.set('r2', { ...event, name: 'Anonymised', erased: true, currency: 'EUR', start: '2030-12-25T18:00:00.000Z' });
	found.seatings.set('s1', { ...event, start: '2030-12-25T18:00:00.000Z' });
	found.seatings.set('s2', { ...event, start: '2030-12-25T20:15:00.000Z' });
	found.seatings.set('s3', { ...event, start: '2030-12-27T18:00:00.000Z' });
	found.events.set('e1', 'Table d’hiver');
	found.roles.set('role1', 'Salle');
	found.users.set('u1', 'Alice Fontaine');
	found.demandes.set('d1', 'Marc Duval');
	found.giftCards.add('g1');
	found.clients.set('sha256:abc', { key: 'a2V5', name: 'Alice Fontaine' });
	return found;
}

/** With the no-break spaces of the dates and of the money written as spaces. */
const said = (of: JournalLine) => sentenceText(journalSentence(of, names())).replace(/\s/g, ' ');

describe('the sentence of a line of the Journal', () => {
	it('names the Client, the two hours of a Move and the Event', () => {
		expect(said(line('reservation.moved', { fromSeatingId: 's1', toSeatingId: 's2' }))).toBe(
			'Réservation d’Alice Fontaine déplacée de 19 h 00 à 21 h 15 · Table d’hiver'
		);
	});

	it('says the day of a Seating that is not the day of the line', () => {
		expect(said(line('reservation.moved', { fromSeatingId: 's1', toSeatingId: 's3' }))).toContain(
			'de 19 h 00 à 19 h 00 le 27 déc. 2030'
		);
	});

	const kept = (start: string, timeZone = ZONE) => ({ start, timeZone });
	const moved = (metadata: object) => said(line('reservation.moved', { fromSeatingId: 's1', toSeatingId: 's2', ...metadata }));

	// The Seatings of the ids are at 19 h 00 and 21 h 15: what the line keeps is read first.
	it('reads the two hours a Move kept, and says once a day they share', () => {
		expect(moved({ from: kept('2030-12-25T17:00:00.000Z'), to: kept('2030-12-25T19:30:00.000Z') })).toContain(
			'déplacée de 18 h 00 à 20 h 30 · '
		);
		expect(moved({ from: kept('2031-01-22T18:00:00.000Z'), to: kept('2031-01-22T20:15:00.000Z') })).toContain(
			'déplacée de 19 h 00 à 21 h 15 le 22 janv. 2031 · '
		);
		expect(moved({ from: kept('2030-12-27T18:00:00.000Z'), to: kept('2030-12-25T20:15:00.000Z') })).toContain(
			'déplacée de 19 h 00 le 27 déc. 2030 à 21 h 15 · '
		);
	});

	it.each([
		['one hour only', { from: kept('2030-12-25T17:00:00.000Z'), fromSeatingId: undefined, to: undefined, toSeatingId: undefined }],
		['a string', { from: '19:00', to: kept('2030-12-25T20:15:00.000Z') }],
		['no date', { from: kept('bientôt'), to: kept('2030-12-25T20:15:00.000Z') }],
		['no zone', { from: kept('2030-12-25T17:00:00.000Z', 'Lyon'), to: kept('2030-12-25T20:15:00.000Z') }],
		['nothing', { from: null, to: null }],
	])('keeps the short sentence of a Move with %s', (_, metadata) => {
		expect(moved(metadata)).toBe('Réservation d’Alice Fontaine déplacée vers une autre séance · Table d’hiver');
	});

	it('links what still exists', () => {
		const parts = journalSentence(line('reservation.cancel'), names());
		expect(parts.filter((part) => part.href).map((part) => part.href)).toEqual(['/admin/reservations/r1', '/admin/events/e1']);
	});

	it('says what is left once it is gone, without a link', () => {
		const parts = journalSentence(line('reservation.cancel', null, { entityId: 'gone' }), names());
		expect(sentenceText(parts)).toBe('Réservation supprimée : annulée');
		expect(parts.some((part) => part.href)).toBe(false);
	});

	it('says « Client effacé » for a guest erased', () => {
		expect(said(line('reservation.details_corrected', { changed: ['name', 'phone'] }, { entityId: 'r2' }))).toBe(
			'Réservation (Client effacé) : informations du client modifiées (nom, téléphone) · Table d’hiver, 25 déc. 2030, 19 h 00'
		);
	});

	it('tells a party removed at the door, with the name only an older line holds', () => {
		const meta = { eventId: 'e1', quantity: 3, seatingId: 's1', seatingStart: '2030-12-25T18:00:00.000Z', origin: 'walk_in' };
		expect(said(line('reservation.remove', meta, { entityId: 'gone' }))).toBe(
			'Réservation supprimée : Walk-in de 3 personnes retiré · Table d’hiver, 25 déc. 2030, 19 h 00'
		);
		expect(said(line('reservation.remove', { guestName: 'Ana', quantity: 1 }, { entityId: 'gone' }))).toBe(
			'Réservation supprimée (Ana) : groupe de 1 personne retiré'
		);
		expect(said(line('reservation.remove', { guestName: 'Anonymised', quantity: 1 }, { entityId: 'gone' }))).toContain(
			'(Client effacé)'
		);
	});

	it('says the Seatings closed to bookings', () => {
		const closed = line('seating.close_bookings', { seatingIds: ['s1'] }, { entityType: 'session', entityId: 's1' });
		expect(said(closed)).toBe('Table d’hiver fermé aux réservations · 19 h 00');
		expect(said({ ...closed, action: 'seating.reopen_bookings' })).toBe('Table d’hiver rouvert aux réservations · 19 h 00');
		expect(said({ ...closed, metadata: { seatingIds: ['gone'] } })).toBe('Séance supprimée : fermée aux réservations');

		// Done on another day: the day they share is said once.
		const before = { ...closed, at: '2030-12-20T10:00:00.000Z' };
		expect(said({ ...before, metadata: { seatingIds: ['s1', 's2'] } })).toBe('Table d’hiver fermé aux réservations · 19 h 00, 21 h 15 le 25 déc. 2030');
		expect(said({ ...before, metadata: { seatingIds: ['s1', 's3'] } })).toBe(
			'Table d’hiver fermé aux réservations · 19 h 00 le 25 déc. 2030, 19 h 00 le 27 déc. 2030'
		);
	});

	it('says the publication, « À la une » and the Portfolio of an Event, even a deleted one', () => {
		const of = (action: string, metadata: unknown, entityId = 'e1') => said(line(action, metadata, { entityType: 'event', entityId }));
		expect(of('event.publication', { before: 'private', after: 'public' })).toBe('Table d’hiver : Privé → Public');
		expect(of('event.publication', { before: null, after: 'private' })).toBe('Table d’hiver créé : Privé');
		expect(of('event.publication', { before: 'public', after: 'draft' }, 'gone')).toBe('Événement supprimé : Public → Brouillon');
		expect(of('event.spotlight', { enabled: true, replacedEventId: 'gone' })).toBe('Table d’hiver mis à la une, à la place de : Événement supprimé');
		expect(of('event.portfolio', { enabled: false })).toBe('Table d’hiver retiré du Portfolio');
	});

	it('says each pair of prices or of places once', () => {
		const of = (action: string, metadata: unknown) => said(line(action, metadata, { entityType: 'event', entityId: 'e1' }));
		const eur = (amount: number | null) => ({ amount, currency: 'EUR' });
		const changes = [{ before: eur(8500), after: eur(9500) }, { before: eur(6000), after: eur(null) }];
		expect(of('event.prices', { changes, seatingIds: ['s1', 's2'] })).toBe(
			'Table d’hiver : prix 85,00 € → 95,00 €, 60,00 € → aucun · 2 séances'
		);
		expect(of('event.seats', { changes: [{ before: null, after: 40 }], seatingIds: [] })).toBe('Table d’hiver : places sans limite → 40');
		// A Seating deleted since: the change stays, its hour is gone.
		expect(of('event.seats', { changes: [{ before: 40, after: 30 }], seatingIds: ['gone'] })).toBe('Table d’hiver : places 40 → 30');
		expect(of('event.prices', {})).toBe('Table d’hiver : prix modifiés');
		expect(of('event.seats', null)).toBe('Table d’hiver : places modifiées');
	});

	it('says an account that is gone without inventing a name', () => {
		const given = line('event_staff.assign', { userId: 'gone', role: 'Salle' }, { entityType: 'event', entityId: 'e1' });
		expect(said(given)).toBe('Rôle « Salle » donné à un compte supprimé · Table d’hiver');
		expect(said({ ...given, action: 'event_staff.adjust' })).toBe('Droits d’un compte supprimé ajustés · Table d’hiver');
	});

	it('says from which Event another was made, deleted since or not', () => {
		const copy = (entityId: string) => line('event.duplicate', { sourceId: 'e1' }, { entityType: 'event', entityId });
		expect(said(copy('e1'))).toBe('Table d’hiver créé en dupliquant : Table d’hiver');
		expect(said(copy('gone'))).toBe('Événement supprimé depuis, créé en dupliquant : Table d’hiver');
	});

	it.each([
		[{ field: 'maintenanceMode', enabled: true }, 'Site fermé au public'],
		[{ field: 'maintenanceMode', enabled: false }, 'Site ouvert au public'],
		[{ field: 'giftCardsEnabled', enabled: false }, 'Vente de cartes cadeaux arrêtée'],
		[{ field: 'senderEmail', before: 'a@x.fr', after: 'b@x.fr' }, 'Adresse expéditeur : a@x.fr → b@x.fr'],
		[{ field: 'senderEmail' }, 'Adresse expéditeur modifiée'],
		[{ field: 'heroImage' }, 'Photo d’accueil modifiée'],
		[{ field: 'heroVideo', cleared: true }, 'Vidéo d’accueil retirée'],
		[null, 'Paramètres modifiés'],
	])('says which setting changed: %j', (metadata, sentence) => {
		expect(said(line('settings.update', metadata, { entityType: 'settings' }))).toBe(sentence);
	});

	it('says the money of the lines about money', () => {
		expect(said(line('reservation.refund', { amount: 4500 }))).toMatch(/^Réservation d’Alice Fontaine : 45,00 € remboursés · /);
		expect(said(line('reservation.refund'))).toContain('Alice Fontaine remboursée');
		expect(said(line('reservation.refund_failed', { amount: 0, owedOtherwise: 2000 }))).toContain('20,00 € à rendre autrement');
		expect(said(line('reservation.refund_failed', { amount: 1000, missing: 3000, reason: 'x' }))).toContain(
			'remboursement de 30,00 € non abouti'
		);
		expect(said(line('reservation.balance_settled', { collected: 4500 }))).toContain('Solde réglé (45,00 €)');
	});

	it('says by which ways a Ticket was sent again, and what a refused refund leaves', () => {
		expect(said(line('reservation.ticket_sent', { ways: ['email', 'sms'] }))).toContain('billet renvoyé par email et SMS');
		expect(said(line('reservation.refund_dropped', { amount: 4320, currency: 'EUR' }))).toContain('plus rien à rendre (43,20 €)');
		expect(said(line('reservation.given_otherwise', { amount: 3500 }))).toContain('35,00 € rendus autrement');
		expect(said(line('reservation.refund_failed', { by: 'stripe' }))).toContain('remboursement non abouti');
	});

	it('names an email sent again or closed, and its Reservation', () => {
		const of = (action: string, metadata: object) => said(line(action, metadata, { entityType: 'email', entityId: 'm1' }));
		expect(of('email.sent_again', { kind: 'ticket_confirmation', reservationId: 'r1', corrected: true })).toBe(
			'Email « Billet » renvoyé à une adresse corrigée · Réservation d’Alice Fontaine'
		);
		expect(of('email.settled', { kind: 'newsletter_confirmation' })).toBe(
			'Email « Inscription à la newsletter » retiré de la liste des emails non partis, sans être renvoyé'
		);
		expect(of('email.deleted', { kind: 'ticket_confirmation' })).toBe('Email « Billet » supprimé de la liste des emails');
	});

	it('says what became of a payment that Stripe was asked about again', () => {
		expect(said(line('payment.read_again', { outcome: 'confirmed' }))).toContain('paiement relu chez Stripe : réservation confirmée');
		expect(said(line('payment.read_again', { outcome: 'refunded' }))).toContain('remboursé, il est arrivé trop tard');
		expect(said(line('payment.read_again', { outcome: 'noted' }))).toContain('noté comme reçu');
	});

	it('names a role, a demande, a gift card and a client, with their page', () => {
		const role = line('staff_role.update', { name: 'Salle' }, { entityType: 'staff_role', entityId: 'role1' });
		expect(said(role)).toBe('Rôle « Salle » modifié');
		expect(said({ ...role, action: 'staff_role.delete', entityId: 'gone' })).toBe('Rôle « Salle » supprimé');
		expect(said(line('gift_card.issue', { code: '••••AB', amount: 5000 }, { entityType: 'gift_card', entityId: 'g1' }))).toBe(
			'Carte cadeau ••••AB émise (50,00 €)'
		);
		const demande = line('demande.update', { before: { status: 'new' }, after: { status: 'lost' } }, { entityType: 'contact_submission', entityId: 'd1' });
		expect(said(demande)).toBe('Demande de Marc Duval : Nouvelle → Perdue');
		const notes = line('guest.notes.update', {}, { entityType: 'guest', entityId: 'sha256:abc' });
		expect(journalSentence(notes, names())[1]).toEqual({ text: 'Alice Fontaine', href: '/admin/clients/a2V5' });
		expect(said({ ...notes, entityId: 'sha256:gone' })).toBe('Notes d’un client modifiées (Client effacé)');
	});

	it('says whether a gift card was prolonged or shortened, and to whom it was sent again', () => {
		const card = { entityType: 'gift_card', entityId: 'g1' };
		const code = { code: '••••AB' };
		const until = { ...code, expiresAt: '2028-06-01T12:00:00.000Z' };
		expect(said(line('gift_card.extend', until, card)).replace(/\s/g, ' ')).toBe('Carte cadeau ••••AB prolongée jusqu’au 1er juin 2028');
		expect(said(line('gift_card.extend', { ...until, shortened: true }, card))).toContain('raccourcie jusqu’au');
		expect(said(line('gift_card.resend', { ...code, to: 'recipient' }, card))).toBe('Carte cadeau ••••AB renvoyée par email au destinataire');
		expect(said(line('gift_card.resend', { ...code, to: 'buyer', addressChanged: true }, card))).toBe(
			'Carte cadeau ••••AB renvoyée par email à l’acheteur, à une nouvelle adresse'
		);
	});

	it('says « Autre action », never a code, for an action it does not know', () => {
		expect(said(line('spaceship.launch'))).toBe(UNKNOWN_ACTION);
		expect(said(line('reservation.something'))).toBe(UNKNOWN_ACTION);
		expect(said(line('constructor', null, { entityType: 'constructor' }))).toBe(UNKNOWN_ACTION);
	});

	it('never says « undefined » of a line that holds nothing', () => {
		for (const action of [...Object.keys(TYPE_OF_ACTION), 'settings.update']) {
			for (const metadata of [null, {}]) {
				for (const entityId of ['r1', 'gone', null]) {
					const sentence = said(line(action, metadata, { entityId }));
					expect(sentence, action).not.toMatch(/undefined|null|NaN|\[object/);
					expect(sentence, action).not.toBe(UNKNOWN_ACTION);
				}
			}
		}
	});

	it('says who acted without an account', () => {
		expect(actorWithoutAccount({ by: 'stripe' })).toBe('Stripe');
		expect(actorWithoutAccount({ by: 'guest' })).toBe('Client');
		expect(actorWithoutAccount({ cancelledBy: 'guest' })).toBe('Client');
		expect(actorWithoutAccount(null)).toBe('Compte supprimé');
	});
});

const sources = (folder: string): string[] =>
	readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
		const path = join(folder, entry.name);
		if (entry.isDirectory()) return sources(path);
		return /\.(ts|js|svelte)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [path] : [];
	});

/** The object written after `open`, braces and all. */
function objectAt(source: string, open: number) {
	let depth = 0;
	for (let end = open; end < source.length; end++) {
		if (source[end] === '{') depth++;
		else if (source[end] === '}' && --depth === 0) return source.slice(open, end + 1);
	}
	return source.slice(open);
}

/** Every place that writes a line, read from the code. */
function writtenLines() {
	const files = [...sources('src'), ...sources('scripts')].map((path) => ({
		path,
		source: readFileSync(path, 'utf8'),
	}));
	const constants = new Map(
		files.flatMap(({ source }) => [...source.matchAll(/const ([A-Z_]+) = '([a-z_]+\.[a-z_.]+)'/g)].map((m) => [m[1], m[2]] as const))
	);
	// A constant imported by a second name.
	for (const { source } of files) {
		for (const [, other, name] of source.matchAll(/\b([A-Z_]+) as ([A-Z_]+)\b/g)) {
			const action = constants.get(other);
			if (action) constants.set(name, action);
		}
	}
	return files
		// The helper itself passes on what it is given.
		.filter(({ path }) => !path.endsWith(join('services', 'audit-log.ts')))
		.flatMap(({ path, source }) => {
			const calls = [...source.matchAll(/\brecordAuditLog\(|\brecordAuditLogIn\(\s*\w+,|\.insert\(auditLog\)/g)];
			return calls.map((call) => {
				const after = source.slice(call.index + call[0].length);
				const opening = after.match(/^(\s*\.values\()?\s*\{/);
				const body = opening ? objectAt(source, call.index + call[0].length + opening[0].length - 1) : '';
				const expression = body.match(/\baction(?::\s*([^,}]+))?/)?.[1]?.trim() ?? '';
				const actions = [
					...[...expression.matchAll(/'([a-z_]+\.[a-z_.]+)'/g)].map((m) => m[1]),
					...(expression.match(/\b[A-Z_]{4,}\b/g) ?? []).flatMap((name) => constants.get(name) ?? []),
				];
				// A field can be chosen on the spot: every name it can take.
				const chosen = body.match(/\bfield: ([^,}]+)/)?.[1] ?? '';
				const fields = [...chosen.matchAll(/'([a-zA-Z]+)'/g)].map((m) => m[1]);
				return { where: `${path}: ${expression || call[0]}`, actions, fields };
			});
		});
}

describe('every line the code writes', () => {
	const written = writtenLines();

	it('has an action that can be read from the code', () => {
		expect(written.length).toBeGreaterThan(50);
		expect(written.filter((call) => call.actions.length === 0).map((call) => call.where)).toEqual([]);
	});

	it('has a sentence and a « Type »', () => {
		for (const { actions, fields, where } of written) {
			for (const action of actions) {
				for (const field of fields.length ? fields : [undefined]) {
					const sentence = said(line(action, field ? { field } : {}));
					expect(sentence, where).not.toBe(UNKNOWN_ACTION);
					if (action === 'settings.update') expect(sentence, where).not.toBe('Paramètres modifiés');
					else expect(TYPE_OF_ACTION[action], where).toBeDefined();
				}
			}
		}
	});
});

describe('the promo codes and the accounts', () => {
	const account = (action: string, metadata: unknown, entityId = 'u1') =>
		journalSentence(line(action, metadata, { entityType: 'user', entityId }), names());
	const text = (parts: ReturnType<typeof account>) => sentenceText(parts);

	it('says a code, what it takes off when it is made, and its Event', () => {
		const code = (action: string, metadata: unknown) => said(line(action, metadata, { entityType: 'promo_code', entityId: 'p1' }));
		const made = { code: 'NOEL', eventId: 'e1', discountType: 'amount', discountValue: 1500, currency: 'EUR' };
		expect(code('promo_code.create', made)).toBe('Code promo NOEL créé (−15,00 €) · Table d’hiver');
		expect(code('promo_code.deactivate', { code: 'NOEL', eventId: 'gone' })).toBe('Code promo NOEL désactivé · Événement supprimé');
		expect(code('promo_code.create', null)).toBe('Code promo créé · Événement supprimé');
	});

	it('says whose account, with a link to its list', () => {
		const parts = account('account.deactivate', { role: 'admin' });
		expect(text(parts)).toBe('Compte Admin d’Alice Fontaine désactivé');
		expect(parts[1]).toEqual({ text: 'Alice Fontaine', href: '/admin/team?onglet=admin' });
		expect(text(account('account.update', { role: 'staff', changed: ['email', 'phone'] }))).toBe(
			'Compte Staff d’Alice Fontaine changé : email, téléphone'
		);
	});

	it('says what is left of an account that is gone, and never « undefined »', () => {
		expect(text(account('account.create', { role: 'staff' }, 'gone'))).toBe('Compte Staff créé (un compte supprimé)');
		expect(text(account('account.update', { changed: ['name', 'other'] }, 'gone'))).toBe('Compte changé (un compte supprimé) : nom');
		expect(text(account('account.link', null, 'gone'))).toBe('Lien envoyé à un compte supprimé');
		expect(text(account('account.update', null))).toBe('Compte d’Alice Fontaine changé');
	});
});

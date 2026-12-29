// @vitest-environment node
/** The Journal as it is read: the pages of lines, the two filters and the names. */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import {
	auditLog,
	contactSubmissions,
	events,
	eventSessions,
	reservations,
	staffRoles,
	users,
} from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	get db() {
		return testDb;
	},
	runMigrations: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isDevelopment: () => true,
}));

const { countJournal, journalFilters, journalPeople, readJournal } = await import('../../src/lib/server/services/journal');
const { guestAuditId } = await import('../../src/lib/server/services/guest-notes');
const { sentenceText } = await import('../../src/lib/utils/journal');

beforeEach(async () => {
	await setupTestDatabase();
	await testDb.delete(auditLog);
	await testDb.delete(users);
});

afterAll(async () => {
	await closeTestDatabase();
});

const NONE = { par: '', type: '' };
const said = (entry: { sentence: { text: string }[] }) => sentenceText(entry.sentence).replace(/\s/g, ' ');

async function account(firstName: string, lastName: string) {
	const [user] = await testDb
		.insert(users)
		.values({ email: `${firstName.toLowerCase()}@example.com`, passwordHash: '!', firstName, lastName, role: 'admin' })
		.returning();
	return user;
}

async function seating() {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Winter table',
			titleFr: 'Table d’hiver',
			startDate: new Date('2030-12-25T18:00:00Z'),
			endDate: new Date('2030-12-25T22:00:00Z'),
			visibility: 'public',
			timeZone: 'Europe/Paris',
		})
		.returning();
	const [startTime, endTime] = [new Date('2030-12-25T18:00:00Z'), new Date('2030-12-25T22:00:00Z')];
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [session] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId,
			startTime: new Date('2030-12-25T18:00:00Z'),
			endTime: new Date('2030-12-25T22:00:00Z'),
			totalCapacity: 40,
			availableCapacity: 40,
		})
		.returning();
	return { event, session };
}

async function book(seatingId: string, guestName: string, guestEmail: string) {
	const [row] = await testDb
		.insert(reservations)
		.values({ eventSessionId: seatingId, guestName, guestEmail, quantity: 2, totalAmount: 0, status: 'confirmed', accessToken: crypto.randomUUID(), expiresAt: new Date(), depositAmount: 0, balanceAmount: 0 })
		.returning();
	return row;
}

/** Lines written three at a time at the same instant, to the microsecond. */
const writeMany = (count: number) =>
	testDb.execute(sql`
		insert into audit_log (action, entity_type, metadata, created_at)
		select 'talent.delete', 'talent', jsonb_build_object('n', n),
			timestamptz '2020-01-01 00:00:00.000001Z' + (n / 3) * interval '1 microsecond'
		from generate_series(1, ${count}::int) as n`);

describe('the pages of the Journal', () => {
	it('gives 450 lines by 200, each once, lines of the same instant included', async () => {
		await writeMany(450);

		const first = await readJournal(NONE);
		// Written meanwhile: shifts nothing.
		await testDb.insert(auditLog).values({ action: 'event.delete', entityType: 'event' });
		const second = await readJournal(NONE, first.next!);
		const third = await readJournal(NONE, second.next!);

		expect([first, second, third].map((page) => page.entries.length)).toEqual([200, 200, 50]);
		expect(third.next).toBeNull();
		const ids = [first, second, third].flatMap((page) => page.entries.map((entry) => entry.id));
		expect(new Set(ids).size).toBe(450);
		expect(await countJournal(NONE)).toBe(451);
	});

	it('has no next page when the lines are exactly 200', async () => {
		await writeMany(200);
		expect((await readJournal(NONE)).next).toBeNull();
	});
});

describe('the two filters', () => {
	it('keeps the lines of a person, of Stripe, of the Clients, and of a « Type »', async () => {
		const camille = await account('Camille', 'Roy');
		const line = (action: string, metadata: Record<string, unknown> | null = null, adminId: string | null = camille.id) => ({
			action,
			entityType: action === 'settings.update' ? 'settings' : 'reservation',
			metadata,
			adminId,
		});
		await testDb.insert(auditLog).values([
			line('settings.update', { field: 'maintenanceMode', enabled: true }),
			line('settings.update', { field: 'giftCardsEnabled', enabled: false }),
			line('reservation.refund', { amount: 100 }),
			line('reservation.refund_failed', { missing: 100, by: 'stripe' }, null),
			line('reservation.cancel', { by: 'guest' }, null),
			line('check_in.undo'),
		]);
		const kept = async (par: string, type: string) =>
			(await readJournal({ par, type })).entries.map(said).sort();

		expect(await kept('', 'site')).toEqual(['Site fermé au public']);
		expect(await kept('', 'parametres')).toEqual(['Vente de cartes cadeaux arrêtée']);
		expect(await kept('', 'argent')).toHaveLength(2);
		expect(await kept('', 'arrivees')).toHaveLength(1);
		expect(await kept('', 'comptes')).toEqual([]);
		expect(await kept('stripe', '')).toHaveLength(1);
		expect(await kept('client', '')).toEqual(['Réservation supprimée : annulée']);
		expect(await kept(camille.id, '')).toHaveLength(4);
		expect(await kept(camille.id, 'argent')).toHaveLength(1);
		expect((await readJournal({ par: camille.id, type: '' })).entries[0].by).toBe('Camille Roy');
		expect((await readJournal({ par: 'client', type: '' })).entries[0].by).toBe('Client');
		expect(await journalPeople()).toEqual([
			{ value: camille.id, label: 'Camille Roy' },
			{ value: 'stripe', label: 'Stripe' },
			{ value: 'client', label: 'Client' },
		]);
	});

	it('reads them from the address, and ignores what was written by hand', () => {
		const read = (query: string) => journalFilters(new URLSearchParams(query));
		expect(read('par=client&type=argent')).toEqual({ par: 'client', type: 'argent' });
		expect(read("par=1'or'1&type=tout")).toEqual(NONE);
	});

	it('are answered by « Afficher plus » too, to an Admin only', async () => {
		await writeMany(1);
		const { GET } = await import('../../src/routes/api/admin/audit-log/+server');
		const ask = (role: string) =>
			GET({ locals: { user: { id: 'u', role } }, url: new URL('http://localhost/api?type=argent&apres=nonsense') } as never);

		expect(await (await ask('admin')).json()).toEqual({ entries: [], next: null });
		await expect(async () => ask('staff')).rejects.toBeTruthy();
	});
});

describe('the names', () => {
	it('are read when the page opens, one request per kind, and « Client effacé » once erased', async () => {
		const { event, session } = await seating();
		const parties = [];
		for (let n = 0; n < 30; n++) parties.push(await book(session.id, `Guest ${n}`, `guest${n}@example.com`));
		const alice = await book(session.id, 'Alice Fontaine', 'Alice@Example.com ');
		const erased = await book(session.id, 'Anonymised', 'anonymised@invalid');
		const [role] = await testDb.insert(staffRoles).values({ name: 'Vestiaire' }).returning();
		const clerk = await account('Marc', 'Salle');
		const [demande] = await testDb
			.insert(contactSubmissions)
			.values({ name: 'Marc Duval', email: 'marc@example.com', inquiryType: 'other', message: 'Bonjour' })
			.returning();
		await testDb.insert(auditLog).values([
			...[...parties, alice, erased].map((party) => ({ action: 'reservation.cancel', entityType: 'reservation', entityId: party.id })),
			{ action: 'staff_role.update', entityType: 'staff_role', entityId: role.id, metadata: { name: 'Vestiaire' } },
			{ action: 'demande.create_event', entityType: 'contact_submission', entityId: demande.id, metadata: { eventId: event.id } },
			{ action: 'guest.notes.update', entityType: 'guest', entityId: guestAuditId('alice@example.com') },
			{ action: 'event_staff.assign', entityType: 'event', entityId: event.id, metadata: { userId: clerk.id, role: 'Salle' } },
			// Not an id: an old or odd line must not make the page fail.
			{ action: 'seating.close_bookings', entityType: 'session', entityId: 'nonsense' },
		]);

		const select = vi.spyOn(testDb, 'select');
		const { entries } = await readJournal(NONE);
		// The lines, then the Reservations, the Events, the roles, the accounts, the demandes and the Clients.
		expect(select).toHaveBeenCalledTimes(7);
		select.mockRestore();

		const sentences = entries.map(said);
		expect(sentences).toContain('Réservation d’Alice Fontaine annulée · Table d’hiver, 25 déc. 2030, 19 h 00');
		expect(sentences).toContain('Réservation (Client effacé) annulée · Table d’hiver, 25 déc. 2030, 19 h 00');
		expect(sentences).toContain('Rôle « Vestiaire » modifié');
		expect(sentences).toContain('Demande de Marc Duval : événement créé · Table d’hiver');
		expect(sentences).toContain('Notes sur Alice Fontaine modifiées');
		expect(sentences).toContain('Séance supprimée : fermée aux réservations');
	});
});

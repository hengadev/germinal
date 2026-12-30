// @vitest-environment node
/**
 * The list of the Reservations of the admin, a page at a time, and the files that hold
 * every row that matches.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { events, eventSessions, reservations, payments, waitlist, subscribers, checkIns, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'https://example.test' },
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

beforeEach(async () => {
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function seedEvent(titleFr: string) {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: `${titleFr} (en)`, titleFr, descriptionEn: 'd', descriptionFr: 'd',
			startDate: new Date(), endDate: new Date(), locationEn: 'Paris', locationFr: 'Paris',
			visibility: 'public', depositType: 'fixed', depositValue: 2000,
		})
		.returning();
	return event;
}

async function seedSeating(eventId: string, startsIn: number, titleFr: string | null = null) {
	const startTime = new Date(Date.now() + startsIn);
	const endTime = new Date(startTime.getTime() + 2 * HOUR);
	const [row] = await testDb
		.insert(eventSessions)
		.values({
			eventId,
			serviceId: await seedServiceForSession(testDb, eventId, startTime, endTime, { priceAmount: 6500 }),
			titleFr, startTime, endTime, totalCapacity: 2000, availableCapacity: 2000, published: true,
		})
		.returning();
	return row;
}

let seq = 0;
function booking(sessionId: string, lastName: string, values: Partial<typeof reservations.$inferInsert> = {}): typeof reservations.$inferInsert {
	seq += 1;
	return {
		eventSessionId: sessionId,
		guestEmail: `guest${seq}@example.com`,
		guestName: `Camille ${lastName}`,
		guestFirstName: 'Camille',
		guestLastName: lastName,
		quantity: 2,
		totalAmount: 13000,
		depositAmount: 4000,
		balanceAmount: 9000,
		currency: 'EUR',
		status: 'confirmed',
		accessToken: `atk-list-${Date.now()}-${seq}`,
		expiresAt: new Date(Date.now() + HOUR),
		...values,
	};
}
const seed = (...rows: (typeof reservations.$inferInsert)[]) => testDb.insert(reservations).values(rows).returning();

async function load(address = '') {
	const { load } = await import('../../src/routes/(admin)/admin/reservations/+page.server');
	const data = await load({ locals: { user: { id: 'u', role: 'admin' } }, url: new URL(`http://x/admin/reservations${address}`) } as never);
	return data as unknown as Loaded;
}

interface Loaded {
	reservations: { id: string; guestName: string; meal: string; bookedOn: string; day: string | null; hour: string }[];
	groups: Record<string, { label: string; count: number }>;
	seatings: Record<'upcoming' | 'past', { id: string; label: string }[]>;
	balance: { amount: number; currency: string } | null;
	total: number;
	found: number;
	page: number;
	pageCount: number;
}
const names = (data: Loaded) => data.reservations.map((r) => r.guestName.replace('Camille ', ''));

async function meals() {
	const event = await seedEvent('Table d’hiver');
	const later = await seedSeating(event.id, 9 * DAY, 'Second service');
	const soon = await seedSeating(event.id, 2 * DAY, 'Premier service');
	// Started an hour ago, not over: still at the top.
	const under = await seedSeating(event.id, -HOUR);
	const old = await seedSeating(event.id, -30 * DAY);
	const recent = await seedSeating(event.id, -3 * DAY);
	const at = (minutes: number) => new Date(Date.now() - minutes * 60_000);
	await seed(
		booking(old.id, 'Ancien', { createdAt: at(1) }),
		booking(later.id, 'Loin', { createdAt: at(2), status: 'pending' }),
		booking(soon.id, 'Zola', { createdAt: at(3) }),
		booking(soon.id, 'Énard', { createdAt: at(4), status: 'cancelled' }),
		booking(under.id, 'Maintenant', { createdAt: at(5), balanceSettledAmount: 9000 }),
		booking(recent.id, 'Récent', { createdAt: at(6) })
	);
	return { soon, under, old };
}

describe('the order of the list', () => {
	it('puts the meals that are not over first, the closest first, then the latest past ones, by last name', async () => {
		await meals();
		expect(names(await load())).toEqual(['Maintenant', 'Énard', 'Zola', 'Loin', 'Récent', 'Ancien']);
	});

	it('puts the latest bookings first when asked to', async () => {
		await meals();
		expect(names(await load('?sort=booked'))).toEqual(['Ancien', 'Loin', 'Zola', 'Énard', 'Maintenant', 'Récent']);
	});

	it('says the meal and the day it was booked on each row', async () => {
		await meals();
		const row = (await load()).reservations[1];
		expect(row.meal.replaceAll('\u00a0', ' ')).toMatch(/^\S+\.? \d{1,2}(er)? \S+( \d{4})? · \d{1,2} h \d{2} · Premier service$/);
		expect(row.bookedOn).not.toBe('');
	});

	it('stands each row under the day of its meal, counted on all that matches, and under none with a search', async () => {
		await meals();
		const data = await load();
		const days = data.reservations.map((r) => r.day);
		// Énard and Zola come to the same meal; the meals that are over are apart.
		expect(days[1]).toMatch(/^next \d{4}-\d{2}-\d{2}$/);
		expect(days[2]).toBe(days[1]);
		expect(data.groups[days[1]!]).toEqual({ label: expect.stringMatching(/^\S+\.\s\d{1,2}(er)?\s\S+(\s\d{4})?$/), count: 2 });
		expect(days[5]).toMatch(/^past /);
		expect(data.reservations[1].hour.replaceAll('\u00a0', ' ')).toMatch(/^\d{1,2} h \d{2}$/);

		const found = await load('?q=zola');
		expect(found.reservations.length).toBeGreaterThan(0);
		expect(found.reservations.every((r) => r.day === null)).toBe(true);
		expect(found.groups).toEqual({});
	});

	it('lists the Seatings to come first, the past ones apart, each with its date', async () => {
		const { soon, under, old } = await meals();
		const { seatings } = await load();
		expect(seatings.upcoming.map((s) => s.id).slice(0, 2)).toEqual([under.id, soon.id]);
		expect(seatings.past.map((s) => s.id).at(-1)).toBe(old.id);
		expect(seatings.upcoming[1].label).toMatch(/^Table d’hiver · \S+ \d{1,2}(er)? .+ · \d{1,2} h \d{2}$/);
	});
});

describe('the filters and the count', () => {
	it('counts all that matches, by status, Seating and search', async () => {
		const { soon } = await meals();
		const all = await load();
		expect([all.found, all.total, all.balance]).toEqual([6, 6, null]);

		const cancelled = await load('?status=cancelled');
		expect([names(cancelled), cancelled.found, cancelled.total]).toEqual([['Énard'], 1, 6]);

		const seating = await load(`?seating=${soon.id}`);
		expect(names(seating)).toEqual(['Énard', 'Zola']);
		// The cancelled one has nothing to collect.
		expect(seating.balance).toEqual({ amount: 9000, currency: 'EUR' });

		expect(names(await load('?q=zola'))).toEqual(['Zola']);
		expect((await load('?q=nobody-at-all')).found).toBe(0);
		// What is written by hand in the address is not a filter.
		expect((await load('?status=xyz&seating=gone&sort=no')).found).toBe(6);
	});

	it('collects the balance of a whole Seating, not of the page', async () => {
		const event = await seedEvent('Grand dîner');
		const seating = await seedSeating(event.id, DAY);
		await seed(...Array.from({ length: 30 }, (_, i) => booking(seating.id, `N${i}`)));
		const data = await load(`?seating=${seating.id}`);
		expect([data.reservations.length, data.found, data.balance?.amount]).toEqual([25, 30, 30 * 9000]);
	});
});

describe('the pages', () => {
	it('shows 60 rows over three pages, none twice and none missing, when hours and names are the same', async () => {
		const event = await seedEvent('Table d’hiver');
		const first = await seedSeating(event.id, DAY);
		const [same] = await testDb.select().from(eventSessions);
		const [second] = await testDb.insert(eventSessions).values({ ...same, id: undefined }).returning();
		const rows = await seed(...Array.from({ length: 60 }, (_, i) => booking(i % 2 ? first.id : second.id, 'Martin')));

		const pages = [await load(), await load('?page=2'), await load('?page=3')];
		expect(pages.map((p) => [p.page, p.pageCount, p.reservations.length, p.found])).toEqual([[1, 3, 25, 60], [2, 3, 25, 60], [3, 3, 10, 60]]);
		const seen = pages.flatMap((p) => p.reservations.map((r) => r.id));
		expect(new Set(seen).size).toBe(60);
		expect([...seen].sort()).toEqual(rows.map((r) => r.id).sort());
	});

	it('shows the last page for one that no longer exists, and the first for nonsense', async () => {
		await meals();
		expect(await load('?page=9')).toMatchObject({ page: 1, pageCount: 1, found: 6 });
		expect(await load('?page=-2')).toMatchObject({ page: 1 });
		expect(await load('?page=abc')).toMatchObject({ page: 1 });
	});
});

/** Every cell of these files is without a comma. */
const cells = (csv: string) => {
	const [head, ...lines] = csv.replace('\ufeff', '').split('\n');
	const keys = head.split(',');
	return lines.map((line) => Object.fromEntries(line.split(',').map((value, i) => [keys[i], value])));
};

describe('the files', () => {
	const MANY = 1205;

	it('holds every Reservation that matches, past one batch, in the order of the page', async () => {
		const event = await seedEvent('Table');
		const seating = await seedSeating(event.id, DAY, 'Dîner');
		const other = await seedSeating(event.id, 2 * DAY, 'Autre');
		const rows = await seed(
			...Array.from({ length: MANY }, (_, i) => booking(seating.id, `N${String(i).padStart(4, '0')}`)),
			booking(other.id, 'Ailleurs'),
			booking(seating.id, 'Annulé', { status: 'cancelled' })
		);
		const [staff] = await testDb.insert(users).values({ email: `door-${Date.now()}@example.com`, passwordHash: 'x', firstName: 'Lou', lastName: 'Door', role: 'staff' }).returning();
		const last = rows[MANY - 1];
		await testDb.insert(checkIns).values({ reservationId: last.id, guests: 2, method: 'manual', checkedInBy: staff.id });

		const { exportReservationsToCSV } = await import('../../src/lib/server/services/export');
		const file = cells(await exportReservationsToCSV({ status: 'confirmed', seatingId: seating.id }));
		expect(file).toHaveLength(MANY);
		expect(new Set(file.map((r) => r['Reservation ID'])).size).toBe(MANY);
		expect(file.at(-1)).toMatchObject({
			'Reservation ID': last.id, 'Total Amount': '130', 'Deposit Paid': '40', 'Balance': '90', 'Balance Due': '90', 'Currency': 'EUR', 'Guests Arrived': '2',
		});
		const page = await load(`?status=confirmed&seating=${seating.id}`);
		expect(file.slice(0, 25).map((r) => r['Reservation ID'])).toEqual(page.reservations.map((r) => r.id));
		expect(cells(await exportReservationsToCSV({ search: 'ailleurs' }))).toHaveLength(1);
		// A Seating that nobody has booked is not every Seating.
		expect(cells(await exportReservationsToCSV({ seatingId: '00000000-0000-4000-8000-000000000000' }))).toHaveLength(0);
	});

	it('is sent whole by the address of the file', async () => {
		const { soon } = await meals();
		const { GET } = await import('../../src/routes/(admin)/admin/export/reservations/+server');
		const url = new URL(`http://x/admin/export/reservations?seating=${soon.id}&limit=1`);
		const response = await GET({ locals: { user: { id: 'u', role: 'admin' } }, url } as never);
		expect(cells(await response.text()).map((r) => r['Guest Name'])).toEqual(['Camille Énard', 'Camille Zola']);
	});

	it('holds every payment, waitlist entry and subscriber, past one batch', async () => {
		const event = await seedEvent('Table');
		const seating = await seedSeating(event.id, DAY);
		const rows = await seed(...Array.from({ length: MANY }, (_, i) => booking(seating.id, `P${i}`)));
		await testDb.insert(payments).values(rows.map((r, i) => ({ reservationId: r.id, stripePaymentIntentId: `pi_${r.id}`, idempotencyKey: `key_${r.id}`, amount: 4000 + i, currency: 'EUR', status: 'succeeded' as const })));
		await testDb.insert(waitlist).values(rows.map((r, i) => ({ eventSessionId: seating.id, name: `W ${i}`, email: `w${i}@example.com`, quantity: 1, expiresAt: new Date(Date.now() + DAY) })));
		await testDb.insert(subscribers).values(
			rows.map((_, i) => ({ email: `s${i}@example.com`, source: 'form' as const, consentAt: new Date(), confirmedAt: new Date(), confirmationToken: `c${i}`, unsubscribeToken: `u${i}` }))
		);

		const { exportPaymentsToCSV, exportWaitlistToCSV, exportSubscribersToCSV } = await import('../../src/lib/server/services/export');
		const paid = cells(await exportPaymentsToCSV());
		expect(new Set(paid.map((r) => r['Payment ID'])).size).toBe(MANY);
		expect(paid.map((r) => Number(r['Amount'])).reduce((a, b) => a + b, 0)).toBeCloseTo(rows.reduce((sum, _, i) => sum + (4000 + i) / 100, 0));
		expect(new Set(cells(await exportWaitlistToCSV()).map((r) => r['Entry ID'])).size).toBe(MANY);
		expect(new Set(cells(await exportSubscribersToCSV()).map((r) => r['Email'])).size).toBe(MANY);
	});
});

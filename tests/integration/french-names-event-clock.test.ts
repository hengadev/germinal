// @vitest-environment node
/**
 * The Back-office names an Event and its Seating in French, and gives a
 * Seating's hour and Day on the Event's clock, a booking's and a payment's in
 * Paris time. To be run with TZ=UTC and TZ=Europe/Paris: the server's zone,
 * like the reader's, changes nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { events, eventSessions, payments, reservations, waitlist } from '../../src/lib/server/db/schema';
import WithToasts from '../components/WithToasts.svelte';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isTwilioEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));
// No admin is in the database to sign the Journal.
vi.mock('../../src/lib/server/services/audit-log', () => ({ recordAuditLog: vi.fn(), lastAuditEntry: vi.fn(async () => null) }));
// SvelteKit's modules, which these tests do not load: nothing is sent nor followed.
vi.mock('$app/forms', () => ({ enhance: () => ({}), deserialize: JSON.parse }));
vi.mock('$app/navigation', () => ({
	goto: vi.fn(), invalidate: vi.fn(), invalidateAll: vi.fn(), refreshAll: vi.fn(), replaceState: vi.fn(), pushState: vi.fn(),
	beforeNavigate: vi.fn(), afterNavigate: vi.fn(), onNavigate: vi.fn(),
}));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/'), params: {}, data: {}, form: null }, navigating: { to: null } }));
vi.mock('$app/env', () => ({ browser: false, dev: false, building: false, version: 'test' }));
vi.mock('$app/env/public', () => ({ PUBLIC_SENTRY_DSN: '', PUBLIC_URL: 'http://localhost:5173' }));

beforeAll(async () => {
	await import('../../src/routes/(admin)/admin/reservations/[id]/+page.svelte');
	await import('../../src/routes/(admin)/admin/reservations/new/+page.svelte');
	await import('../../src/routes/(admin)/admin/events/+page.svelte');
	await import('../../src/routes/(admin)/admin/+page.svelte');
	await import('../../src/routes/(admin)/admin/reservations/+page.svelte');
	await import('../../src/routes/(admin)/admin/waitlist/+page.svelte');
}, 120_000);
beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

const LONDON = 'Europe/London';
/** A dinner of 19 h 00 in London: 20 h 00 in Paris. */
const DINNER = new Date('2099-02-11T19:00:00Z');

let seq = 0;
/** An Event with one Seating, untitled unless `title` says, a confirmed booking, its payment and somebody waiting. */
async function booked(over: Partial<typeof events.$inferInsert> = {}, start = DINNER, title: string | null = null) {
	const n = ++seq;
	const [event] = await testDb
		.insert(events)
		.values({
			titleFr: 'Table d’hiver', titleEn: 'Winter Table', startDate: start, endDate: new Date(start.getTime() + 4 * 3_600_000),
			visibility: 'public', depositType: 'fixed', depositValue: 2000, ...over,
		})
		.returning();
	const endTime = new Date(start.getTime() + 4 * 3_600_000);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: await seedServiceForSession(testDb, event.id, start, endTime),
			startTime: start, endTime, totalCapacity: 40, availableCapacity: 38, published: true, titleFr: title,
		})
		.returning();
	// Booked at half past midnight in Paris, the 1st of January.
	const at = new Date('2026-12-31T23:30:00Z');
	const [reservation] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id, guestName: `Client ${n}`, guestEmail: `client${n}@example.com`, quantity: 2, status: 'confirmed',
			currency: 'EUR', totalAmount: 7000, depositAmount: 7000, balanceAmount: 0, confirmedAt: at, createdAt: at, expiresAt: at,
			accessToken: `atk-names-${n}`,
		})
		.returning();
	await testDb.insert(payments).values({
		reservationId: reservation.id, stripePaymentIntentId: `pi-names-${n}`, idempotencyKey: `idk-names-${n}`,
		amount: 7000, currency: 'EUR', createdAt: at, status: 'succeeded',
	});
	await testDb.insert(waitlist).values({
		eventSessionId: seating.id, name: `Attente ${n}`, email: `attente${n}@example.com`, quantity: 2, expiresAt: start, createdAt: at,
	});
	return { eventId: event.id, seatingId: seating.id, id: reservation.id };
}

const asAdmin = (address: string, params = {}) =>
	({ url: new URL(address, 'http://localhost'), params, locals: { user: { id: 'a1', role: 'admin' } } }) as never;
/** What a page says, its no-break spaces made ordinary. */
const said = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
/** The page as the admin layout draws it: with toasts to ask for. */
const show = (component: unknown, data: unknown) =>
	said(render(WithToasts as Component<any>, { props: { component, data, form: null } }).body);

const load = {
	dashboard: async () => (await import('../../src/routes/(admin)/admin/+page.server')).load(asAdmin('/admin')) as Promise<any>,
	reservations: async (address = '') => (await import('../../src/routes/(admin)/admin/reservations/+page.server')).load(asAdmin(`/admin/reservations${address}`)) as Promise<any>,
	booking: async (id: string) =>
		(await import('../../src/routes/(admin)/admin/reservations/[id]/+page.server')).load(asAdmin(`/admin/reservations/${id}`, { id })) as Promise<any>,
	invitation: async () => (await import('../../src/routes/(admin)/admin/reservations/new/+page.server')).load(asAdmin('/admin/reservations/new')) as Promise<any>,
	events: async () => (await import('../../src/routes/(admin)/admin/events/+page.server')).load(asAdmin('/admin/events')) as Promise<any>,
	event: async (id: string) =>
		(await import('../../src/routes/(admin)/admin/events/[id]/+page.server')).load(asAdmin(`/admin/events/${id}`, { id })) as Promise<any>,
	waitlist: async () => (await import('../../src/routes/(admin)/admin/waitlist/+page.server')).load(asAdmin('/admin/waitlist')) as Promise<any>,
};

describe('a dinner of 19 h 00 in London', () => {
	it('is at 19 h 00 on the page of its booking, which says once whose hour it is', async () => {
		const { id } = await booked({ timeZone: LONDON });
		const data = await load.booking(id);
		const page = show((await import('../../src/routes/(admin)/admin/reservations/[id]/+page.svelte')).default, data);

		expect(page).toContain('Table d’hiver');
		expect(page).toContain('Dîner, mercredi 11 février 2099, 19 h 00');
		expect(page).toContain('19 h 00 – 23 h 00 (heure de Londres)');
		expect(page).toContain('11 févr. 2099');
		expect(page.match(/heure de Londres/g)).toHaveLength(1);
		expect(page).not.toMatch(/20 h 00|12 févr/);
		// The booking was made at a Paris hour, the 1st of January.
		expect(page).toContain('1er janv. 2027 à 0 h 30');
	});

	it('says no zone for a dinner in Paris', async () => {
		const { id } = await booked();
		const data = await load.booking(id);
		const page = show((await import('../../src/routes/(admin)/admin/reservations/[id]/+page.svelte')).default, data);
		expect(page).toContain('20 h 00 – 0 h 00');
		expect(page).not.toContain('heure de');
	});

	it('is at 19 h 00 in the invitation form', async () => {
		await booked({ timeZone: LONDON });
		const data = await load.invitation();
		const page = show((await import('../../src/routes/(admin)/admin/reservations/new/+page.svelte')).default, data);
		expect(page).toContain('mer. 11 févr. 2099, 19 h 00 (heure de Londres) — Table d’hiver, dîner · 38 places');
	});

	it('is one Day in the list of Events', async () => {
		// Ending at 23 h 00 in London, which is the next Day in Paris.
		await booked({ timeZone: LONDON });
		const data = await load.events();
		const page = show((await import('../../src/routes/(admin)/admin/events/+page.svelte')).default, data);
		expect(page).toContain('11 févr. 2099');
		expect(page).not.toContain('12 févr.');
	});

	it('is on the Event’s clock in the files, the rest in Paris time, in a form a spreadsheet reads', async () => {
		await booked({ timeZone: LONDON });
		const { exportReservationsToCSV, exportWaitlistToCSV, exportPaymentsToCSV } = await import('../../src/lib/server/services/export');
		const rows = (csv: string) => {
			const [head, line] = csv.split('\n').map((l) => l.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)!.map((cell) => cell.replace(/,$/, '').replace(/^"|"$/g, '')));
			return Object.fromEntries(head.map((name, i) => [name, line[i]]).filter(([name]) => name));
		};

		const booking = rows(await exportReservationsToCSV());
		expect(booking).toMatchObject({
			Event: 'Table d’hiver',
			Session: 'Dîner, mercredi 11 février 2099, 19 h 00',
			'Session Start (Event time zone)': '2099-02-11 19:00',
			'Session End (Event time zone)': '2099-02-11 23:00',
			'Event Time Zone': LONDON,
			'Created At': '2027-01-01 00:30',
			'Confirmed At': '2027-01-01 00:30',
		});
		expect(rows(await exportWaitlistToCSV())).toMatchObject({
			Event: 'Table d’hiver',
			'Session Start (Event time zone)': '2099-02-11 19:00',
			'Event Time Zone': LONDON,
			'Created At': '2027-01-01 00:30',
		});
		expect(rows(await exportPaymentsToCSV())['Created At']).toBe('2027-01-01 00:30');
	});
});

describe('the names', () => {
	it('are the French ones, the English ones only without a French one, « Sans titre » without any', async () => {
		await booked({}, new Date('2099-02-11T18:00:00Z'));
		await booked({ titleFr: null, titleEn: 'Harvest' }, new Date('2099-02-12T18:00:00Z'));
		await booked({ titleFr: null, titleEn: null }, new Date('2099-02-13T18:00:00Z'));
		const names = ['Harvest', 'Sans titre', 'Table d’hiver'];
		const sorted = (list: string[]) => [...new Set(list)].sort();

		const dashboard = await load.dashboard();
		expect(sorted(dashboard.recentBookings.map((b: any) => b.eventTitle))).toEqual(names);
		expect(sorted(dashboard.upcomingSessions.map((s: any) => s.eventTitle))).toEqual(names);
		expect(dashboard.upcomingSessions[0].sessionTitle).toBe('Dîner, mercredi 11 février 2099, 19 h 00');

		const list = await load.reservations();
		expect(sorted(list.reservations.map((r: any) => r.eventTitle))).toEqual(names);

		const waiting = await load.waitlist();
		expect(sorted(waiting.lines.map((line: any) => line.event))).toEqual(names);
		expect(waiting.seatings.map((s: any) => s.title)).toContain('Sans titre · ven. 13 févr. 2099 · Dîner de 19 h 00');
	});

	it('are found in the search of Réservations in French and in English', async () => {
		await booked();
		await booked({ titleFr: 'Braises', titleEn: 'Embers' }, new Date('2099-03-12T18:00:00Z'));
		for (const search of ['hiver', 'winter']) {
			const { reservations: rows } = await load.reservations(`?q=${search}`);
			expect(rows.map((r: any) => r.eventTitle), search).toEqual(['Table d’hiver']);
		}
	});
});

describe('the Day of a Seating, after its name', () => {
	const pages = async () => ({
		dashboard: show((await import('../../src/routes/(admin)/admin/+page.svelte')).default, await load.dashboard()),
		reservations: show((await import('../../src/routes/(admin)/admin/reservations/+page.svelte')).default, await load.reservations()),
		waitlist: show((await import('../../src/routes/(admin)/admin/waitlist/+page.svelte')).default, await load.waitlist()),
	});

	it('is not said again where the name is made of it', async () => {
		await booked({}, new Date('2099-02-11T18:00:00Z'));
		const { dashboard, reservations, waitlist } = await pages();
		const name = 'Dîner, mercredi 11 février 2099, 19 h 00';
		expect(dashboard).toContain(name);
		expect(dashboard).not.toContain(`${name} ·`);
		// Like the list of Réservations, the Waitlist says the Day and the hour of every meal.
		expect(waitlist).toContain('Table d’hiver · mer. 11 févr. 2099 · Dîner de 19 h 00 ·');
		expect(waitlist).not.toContain(name);
		// The list of Réservations says the Day above the meals of that Day, the hour on each line, and no name made of them.
		expect(reservations).toContain('Mer. 11 février 2099 1 réservation');
		expect(reservations).toMatch(/19 h 00 ?, Table d’hiver/);
		expect(reservations).not.toContain(name);
	});

	it('follows a title of its own', async () => {
		const { eventId } = await booked({}, new Date('2099-02-11T18:00:00Z'), 'Second service');
		const { dashboard, reservations, waitlist } = await pages();
		expect(dashboard).toContain('Second service · 11 févr. 2099 à 19 h 00');
		expect(waitlist).toContain('mer. 11 févr. 2099 · Dîner de 19 h 00 (Second service)');
		expect(reservations).toMatch(/19 h 00 ?, Table d’hiver · Second service/);
		// The same bookings, in the Event's own page.
		expect((await load.event(eventId)).reservations).toMatchObject([{ sessionTitle: 'Second service', titled: true }]);
	});
});

describe('an Event that is deleted', () => {
	it('is named in French', async () => {
		const { eventId } = await booked({}, new Date('2099-02-11T18:00:00Z'));
		await testDb.delete(waitlist);
		await testDb.delete(payments);
		await testDb.delete(reservations);
		const { actions } = await import('../../src/routes/(admin)/admin/events/+page.server');
		const body = new FormData();
		body.set('id', eventId);
		const answer = await actions.deleteEvent!({
			request: new Request('http://localhost/admin/events', { method: 'POST', body }),
			locals: { user: { id: 'a1', role: 'admin' } },
		} as never);
		expect(answer).toEqual({ success: 'Événement « Table d’hiver » supprimé' });
	});
});

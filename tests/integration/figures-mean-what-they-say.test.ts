// @vitest-environment node
/**
 * What the figures of the first page, of a Client, of Bilan and of Analytiques
 * count: the visits, what was paid, and the Events a rate is over.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { checkIns, events, eventSessions, payments, reservations } from '../../src/lib/server/db/schema';
import { guestKeyFromEmail } from '../../src/lib/utils/guest-email';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));
// The window that makes an Event needs SvelteKit's forms, and says no figure.
vi.mock('../../src/lib/components/admin/NewEventDialog.svelte', () => ({ default: () => {} }));
// The offer to install the app says no figure either, and needs the browser.
vi.mock('../../src/lib/components/install/InstallCard.svelte', () => ({ default: () => {} }));

beforeAll(async () => {
	await import('../../src/routes/(admin)/admin/+page.svelte');
	await import('../../src/routes/(admin)/admin/events/[id]/Bilan.svelte');
}, 120_000);
beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

const HOUR_MS = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR_MS);
const daysAgo = (days: number) => hoursAgo(days * 24);

/** An Event with one Seating, of two hours from `start`. */
async function eventAt(start: Date, over: Partial<typeof events.$inferInsert> = {}) {
	const [event] = await testDb
		.insert(events)
		.values({ titleFr: 'Braises', titleEn: 'Embers', startDate: start, endDate: start, visibility: 'public', depositType: 'fixed', depositValue: 2000, ...over })
		.returning();
	const endTime = new Date(start.getTime() + 2 * HOUR_MS);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: await seedServiceForSession(testDb, event.id, start, endTime),
			startTime: start, endTime, totalCapacity: 40, availableCapacity: 40, published: true,
		})
		.returning();
	return { id: event.id, seatingId: seating.id };
}

let seq = 0;
async function booking(
	seatingId: string,
	of: {
		email?: string;
		places?: number;
		status?: 'confirmed' | 'cancelled';
		origin?: 'online' | 'walk_in';
		isComp?: boolean;
		online?: number;
		onlineBack?: number;
		onSite?: number;
		/** Guests let in; with `undone`, taken back. */
		arrived?: number;
		undone?: boolean;
		createdAt?: Date;
	} = {}
) {
	const n = ++seq;
	const { places = 2, online = 0, onlineBack = 0, onSite = 0, createdAt = daysAgo(1) } = of;
	const [reservation] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId, guestName: `Client ${n}`, guestEmail: of.email ?? `client${n}@example.com`, quantity: places,
			status: of.status ?? 'confirmed', origin: of.origin ?? 'online', isComp: of.isComp ?? false, currency: 'EUR',
			totalAmount: online + onSite, depositAmount: online, balanceAmount: onSite, balanceSettledAmount: onSite,
			confirmedAt: createdAt, createdAt, expiresAt: createdAt, accessToken: `atk-figures-${n}`,
		})
		.returning();
	if (online) {
		await testDb.insert(payments).values({
			reservationId: reservation.id, stripePaymentIntentId: `pi-figures-${n}`, idempotencyKey: `idk-figures-${n}`,
			amount: online, refundedAmount: onlineBack, currency: 'EUR', createdAt,
			status: onlineBack ? 'partially_refunded' : 'succeeded',
		});
	}
	if (of.arrived) {
		await testDb.insert(checkIns).values({ reservationId: reservation.id, guests: of.arrived, method: 'manual', undoneAt: of.undone ? new Date() : null });
	}
	return reservation.id;
}

async function client(email: string) {
	const { getGuest } = await import('../../src/lib/server/services/guest-summary');
	return (await getGuest(guestKeyFromEmail(email)!))!;
}
const roche = 'roche@example.com';

const asAdmin = (address: string, params = {}) =>
	({ url: new URL(address, 'http://localhost'), params, locals: { user: { id: 'a1', role: 'admin' } } }) as never;
const plain = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const draw = (page: unknown, data: unknown) => plain(render(page as Component<{ data: unknown }>, { props: { data } }).body);

describe('the visits of a Client', () => {
	it('counts who came, in full or in part, and as no-shows the people who did not', async () => {
		const came = await eventAt(daysAgo(30));
		const partly = await eventAt(daysAgo(20));
		const missed = await eventAt(daysAgo(10));
		await booking(came.seatingId, { email: roche, places: 2, arrived: 2 });
		await booking(partly.seatingId, { email: roche, places: 4, arrived: 1 });
		await booking(missed.seatingId, { email: roche, places: 3 });
		// That Event used the check-in: a single person was let in.
		await booking(missed.seatingId, { places: 1, arrived: 1 });

		const found = await client(roche);
		// 3 of the party of 4, and the whole party of 3.
		expect(found).toMatchObject({ visits: 2, noShows: 6, guestsArrived: 3 });
		// The last visit is not the last booking.
		expect(Math.round((Date.now() - new Date(found.lastVisit!).getTime()) / (24 * HOUR_MS))).toBe(20);
	});

	it('takes back the visit of an arrival undone', async () => {
		const event = await eventAt(daysAgo(10));
		await booking(event.seatingId, { email: roche, places: 2, arrived: 2, undone: true });
		await booking(event.seatingId, { places: 1, arrived: 1 });
		expect(await client(roche)).toMatchObject({ visits: 0, noShows: 2, lastVisit: null });
	});

	it('counts the bookings of an Event where nobody used the check-in, and none of them as no-show', async () => {
		const event = await eventAt(daysAgo(10));
		await booking(event.seatingId, { email: roche, places: 2 });
		await booking(event.seatingId, { email: roche, places: 2, status: 'cancelled' });
		expect(await client(roche)).toMatchObject({ visits: 1, noShows: 0 });
	});

	it('leaves today’s dinner to come until it is over, even with people in', async () => {
		const tonight = await eventAt(hoursAgo(1));
		await booking(tonight.seatingId, { email: roche, arrived: 2 });
		await booking(tonight.seatingId, { email: roche });
		expect(await client(roche)).toMatchObject({ visits: 0, noShows: 0, upcoming: 2, lastVisit: null });
	});

	it('ranks both sorts of the list by the visits', async () => {
		const older = await eventAt(daysAgo(30));
		const newer = await eventAt(daysAgo(10));
		await booking(older.seatingId, { email: 'fontaine@example.com', arrived: 1 });
		await booking(newer.seatingId, { email: roche });
		await booking(newer.seatingId, { email: roche });
		await booking(newer.seatingId, { places: 1, arrived: 1 });
		const { listGuests } = await import('../../src/lib/server/services/guest-summary');
		for (const sort of ['visits', 'last-visit'] as const) {
			const { guests } = await listGuests({ sort });
			expect(guests.at(-1)?.email, sort).toBe(roche);
		}
	});
});

describe('« Payé »', () => {
	it('adds what was paid online and on site, less what was given back', async () => {
		const event = await eventAt(daysAgo(10));
		await booking(event.seatingId, { email: 'fontaine@example.com', online: 4000, onSite: 13000 });
		await booking(event.seatingId, { email: roche, online: 20000, onlineBack: 5000 });
		// A cancelled one keeps its Deposit only: what was paid on site was given back.
		await booking(event.seatingId, { email: roche, status: 'cancelled', online: 1000, onSite: 9000 });

		const alice = await client('fontaine@example.com');
		expect(alice.amounts).toEqual([{ currency: 'EUR', amount: 17000 }]);
		expect(alice.reservations.map((r) => r.paid)).toEqual([17000]);
		const { listGuests } = await import('../../src/lib/server/services/guest-summary');
		const { guests } = await listGuests({ sort: 'amount' });
		expect(guests.map((g) => [g.email, g.amounts[0].amount])).toEqual([['fontaine@example.com', 17000], [roche, 16000]]);
	});
});

describe('the first page', () => {
	it('says what was booked in the week, what of it was paid online, and the payments under way', async () => {
		const event = await eventAt(daysAgo(-10));
		await booking(event.seatingId, { online: 32320, onSite: 0 });
		await booking(event.seatingId, { online: 1000, onlineBack: 1000, onSite: 75640 });
		// Confirmed more than a week ago.
		await booking(event.seatingId, { online: 5000, createdAt: daysAgo(9) });

		const { load } = await import('../../src/routes/(admin)/admin/+page.server');
		const { default: page } = await import('../../src/routes/(admin)/admin/+page.svelte');
		const text = draw(page, await load(asAdmin('/admin')));
		// 323,20 + 766,40, of which 323,20 online: the 10,00 given back are out of it.
		expect(text).toContain('Réservé (7 j) 1 089,60 € dont 323,20 € payés en ligne');
		expect(text).toContain('Paiements en cours');
		expect(text).not.toContain('En attente');
	});
});

describe('Analytiques', () => {
	it('adds « Part » up to 100 % with « Autres » after the first ten Events', async () => {
		for (let n = 0; n < 12; n++) {
			const event = await eventAt(daysAgo(10), { titleFr: `Table ${n}` });
			await booking(event.seatingId, { online: 1000 });
		}
		const { getAnalytics } = await import('../../src/lib/server/services/analytics');
		const { eventRevenue } = await getAnalytics('30d');
		expect(eventRevenue).toHaveLength(11);
		expect(eventRevenue.at(-1)).toMatchObject({ eventId: null, eventTitle: 'Autres', rank: null, revenue: 2000, places: 4, payments: 2 });
		expect(eventRevenue.reduce((sum, row) => sum + row.share, 0)).toBe(100);
	});

	it('keeps a sale at 23:30 in Paris on its day, and starts the 7 days at midnight there', async () => {
		const event = await eventAt(daysAgo(-10));
		// 23:30 in Paris on 21 December, and half an hour after midnight on the 23rd.
		await booking(event.seatingId, { online: 500, createdAt: new Date('2026-12-21T22:30:00Z') });
		await booking(event.seatingId, { online: 700, createdAt: new Date('2026-12-22T23:30:00Z') });
		const { getAnalytics } = await import('../../src/lib/server/services/analytics');
		const noon = new Date('2026-12-29T11:00:00Z');
		const all = await getAnalytics('all', noon);
		expect(all.dailyRevenue.map((day) => [day.date, day.revenue])).toEqual([['2026-12-21', 500], ['2026-12-23', 700]]);
		const week = await getAnalytics('7d', noon);
		expect(week.period).toEqual({ from: '2026-12-23', to: '2026-12-29' });
		expect(week.metrics.paidOnline).toEqual([{ currency: 'EUR', amount: 700 }]);
	});

	it('counts the places sold of the confirmed Reservations, walk-ins in and Comps out', async () => {
		const event = await eventAt(daysAgo(1));
		await booking(event.seatingId, { places: 2, online: 4000 });
		await booking(event.seatingId, { places: 3, origin: 'walk_in', onSite: 9000 });
		await booking(event.seatingId, { places: 4, isComp: true });
		await booking(event.seatingId, { places: 5, status: 'cancelled', online: 1000 });
		const { getAnalytics } = await import('../../src/lib/server/services/analytics');
		const { metrics, eventRevenue } = await getAnalytics('30d');
		expect(metrics.placesSold).toBe(5);
		expect(metrics.averageReservation).toEqual([{ currency: 'EUR', amount: 6500 }]);
		expect(eventRevenue[0].places).toBe(5);
	});
});

describe('Bilan', () => {
	it('writes « Pointage non utilisé » in its file, without a rate', async () => {
		const event = await eventAt(daysAgo(2));
		await booking(event.seatingId, { places: 36, onSite: 106400 });
		const { exportBilanToCSV } = await import('../../src/lib/server/services/export');
		const [header, line] = (await exportBilanToCSV('tout')).split('\n');
		const cell = (name: string) => line.split(',')[header.split(',').indexOf(name)];
		expect([cell('Arrivés'), cell('No-shows'), cell('Remplissage'), cell('No-show')]).toEqual(['Pointage non utilisé', 'Pointage non utilisé', '', '']);
	});

	/** The tab « Bilan » of an Event, as its editor draws it. */
	async function readTab(id: string) {
		const { load } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
		const { default: tab } = await import('../../src/routes/(admin)/admin/events/[id]/Bilan.svelte');
		return draw(tab, await load(asAdmin(`/admin/events/${id}`, { id })));
	}

	it('says « Payé en ligne » on the tab of an Event paid entirely online', async () => {
		const event = await eventAt(daysAgo(2), { depositType: 'percent', depositValue: 100 });
		await booking(event.seatingId, { online: 4000 });
		const text = await readTab(event.id);
		expect(text).toContain('Payé en ligne 40,00 €');
		expect(text).not.toContain('Acomptes conservés');
	});

	it('says « Pointage non utilisé » on the tab too, once the Event is over', async () => {
		const over = await eventAt(daysAgo(2));
		await booking(over.seatingId, { places: 4 });
		expect(await readTab(over.id)).toMatch(/ 4 — — 0 · 0 0 · 0 Total événement 4 Pointage non utilisé 0 · 0 /);

		const toCome = await eventAt(daysAgo(-2));
		await booking(toCome.seatingId, { places: 4 });
		expect(await readTab(toCome.id)).not.toContain('Pointage non utilisé');
	});
});

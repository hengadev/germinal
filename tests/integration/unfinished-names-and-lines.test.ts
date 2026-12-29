// @vitest-environment node
/**
 * A Menu, a drinks card or an Extra is saved without an English name, and a
 * programme line half written: read again as saved, shown to Guests with the
 * French name, or left out until complete.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, reservations } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';
import { eventPage } from '../../src/lib/utils/event-page';

const testDb = getTestDatabase();
const sentEmails = vi.hoisted(() => [] as unknown[]);

// Queued, or handed to Brevo at once: both are an email that leaves.
vi.mock('../../src/lib/server/jobs/process-email-queue', () => {
	const send = async (message: unknown) => {
		sentEmails.push(message);
	};
	return { queueEmail: vi.fn(send), sendEmailNow: vi.fn(send) };
});
vi.mock('../../src/lib/mock-data', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../src/lib/mock-data')>()),
	USE_MOCK_DATA: false,
}));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => true,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

afterAll(async () => {
	await closeTestDatabase();
});
beforeEach(async () => {
	sentEmails.length = 0;
	await setupTestDatabase();
});

const ADMIN = { user: { id: 'admin-1', email: 'a@example.com', role: 'admin', createdAt: new Date() }, csrfToken: 't' };
const START = new Date('2099-06-10T17:00:00Z');
const END = new Date('2099-06-10T20:00:00Z');

async function seedEvent() {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Summer Table',
			titleFr: 'Table d’été',
			descriptionEn: 'd',
			descriptionFr: 'd',
			startDate: START,
			endDate: END,
			locationEn: 'Paris',
			locationFr: 'Paris',
			visibility: 'public',
		})
		.returning();
	const serviceId = await seedServiceForSession(testDb, event.id, START, END);
	const [session] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime: START, endTime: END, totalCapacity: 20, availableCapacity: 20, published: true })
		.returning();
	return { event, serviceId, session };
}

async function act(name: string, eventId: string, fields: Record<string, string>) {
	const { actions } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
	const form = new FormData();
	for (const [key, value] of Object.entries(fields)) form.set(key, value);
	return (actions as any)[name]({
		request: new Request(`http://x/admin/events/${eventId}?/${name}`, { method: 'POST', body: form }),
		params: { id: eventId },
		locals: ADMIN,
	});
}

async function publicPage(eventId: string) {
	const { load } = await import('../../src/routes/(public)/events/[id]/+page.server');
	const data = (await load({ params: { id: eventId }, locals: { user: null }, setHeaders: () => {} } as any)) as any;
	const view = (lang: string) => eventPage(data.event, data.schedule, lang, (key: string) => key);
	return { data, view };
}

const savedRow = async (eventId: string) => (await testDb.select().from(events).where(eq(events.id, eventId)))[0];

async function saveNames(eventId: string, serviceId: string) {
	const result = await act('savePricing', eventId, {
		pricing: JSON.stringify({
			menus: [{ key: 'new-1', id: null, nameEn: '', nameFr: 'Menu du chef', courses: [], descriptionEn: null, descriptionFr: null }],
			drinkCards: [{ key: 'new-2', id: null, nameEn: '', nameFr: 'Carte des vins', sections: [{ labelEn: '', labelFr: 'Vins', drinks: [{ nameEn: '', nameFr: 'Chablis', descriptionEn: null, descriptionFr: null, priceAmount: 900 }] }], noteEn: null, noteFr: null }],
			services: [{ serviceId, menuKey: 'new-1', drinkCardKey: 'new-2', priceAmount: 5000, clearLegacyPrices: false }],
		}),
		extras: JSON.stringify({
			extras: [{ key: 'new-3', id: null, nameEn: '', nameFr: 'Accord vins', descriptionEn: null, descriptionFr: null, priceAmount: 2500, unit: 'per_person', stock: null, active: true }],
		}),
	});
	expect(result).toMatchObject({ success: expect.any(String) });
}

describe('a Menu, a drinks card and an Extra without an English name', () => {
	it('are saved with a blank one, and read again as such', async () => {
		const { event, serviceId } = await seedEvent();
		await saveNames(event.id, serviceId);

		const { loadPricingEditor } = await import('../../src/lib/server/services/service-pricing');
		const { loadExtrasEditor } = await import('../../src/lib/server/services/event-extras');
		const pricing = await loadPricingEditor(event.id);
		expect(pricing.menus[0]).toMatchObject({ nameFr: 'Menu du chef', nameEn: '' });
		expect(pricing.drinkCards?.[0]).toMatchObject({ nameFr: 'Carte des vins', nameEn: '' });
		expect((await loadExtrasEditor(event.id))[0]).toMatchObject({ nameFr: 'Accord vins', nameEn: '' });

		const { draftCompleteness } = await import('../../src/lib/server/services/event-completeness');
		const row = await savedRow(event.id);
		const completeness = await draftCompleteness([{ ...row, visibility: 'draft', media: [], coverMedia: null }] as any);
		const tarifs = completeness[event.id].tabs.find((tab) => tab.tab === 'tarifs');
		expect(tarifs?.warnings.map((w) => w.message)).toEqual([
			'Menu sans nom anglais',
			'Carte des boissons sans nom anglais',
			'Supplément sans nom anglais',
		]);
	});

	it('show their French name on the public page, in English and in French', async () => {
		const { event, serviceId } = await seedEvent();
		await saveNames(event.id, serviceId);
		const page = await publicPage(event.id);
		for (const lang of ['en', 'fr']) {
			const view = page.view(lang);
			expect(view.menus.map((menu) => menu.name)).toEqual(['Menu du chef']);
			expect(view.drinks.map((card) => card.name)).toEqual(['Carte des vins']);
		}
		// The Extras reach the page with both names; the page picks.
		expect(page.data.extras).toEqual([expect.objectContaining({ nameEn: '', nameFr: 'Accord vins' })]);
	});

	it('show the Extra’s French name on the Ticket and in its email, in English and in French', async () => {
		const { event, serviceId, session } = await seedEvent();
		await saveNames(event.id, serviceId);
		const { loadExtrasEditor, resolveBookingExtras } = await import('../../src/lib/server/services/event-extras');
		const [extra] = await loadExtrasEditor(event.id);
		const { reservationExtras } = await import('../../src/lib/server/db/schema');
		const [reservation] = await testDb
			.insert(reservations)
			.values({
				eventSessionId: session.id,
				guestEmail: 'guest@example.com',
				guestName: 'Guest',
				quantity: 2,
				totalAmount: 15000,
				depositAmount: 15000,
				balanceAmount: 0,
				currency: 'EUR',
				status: 'confirmed',
				accessToken: 'token-unfinished',
				expiresAt: new Date(Date.now() + 60_000),
			})
			.returning();
		const { snapshots } = await testDb.transaction((tx) =>
			resolveBookingExtras(tx as any, event.id, 2, [{ extraId: extra.id, quantity: 1 }])
		);
		await testDb.insert(reservationExtras).values(snapshots.map((s) => ({ ...s, reservationId: reservation.id })));

		const { load } = await import('../../src/routes/(public)/tickets/[token]/+page.server');
		const ticket = (await load({ params: { token: 'token-unfinished' } } as any)) as any;
		expect(ticket.reservation.extras).toEqual([expect.objectContaining({ nameEn: '', nameFr: 'Accord vins', quantity: 2 })]);

		const { sendTicketConfirmationEmail } = await import('../../src/lib/server/services/email');
		for (const locale of ['en', 'fr'] as const) {
			sentEmails.length = 0;
			await sendTicketConfirmationEmail({
				guestName: 'Guest',
				guestEmail: 'guest@example.com',
				locale,
				accessToken: 'token-unfinished',
				reservation: { ...reservation, extrasTotal: 5000 },
				session: { ...session, titleEn: 'Dinner', titleFr: 'Dîner' },
				event: await savedRow(event.id),
				extras: snapshots,
			} as any);
			const message = JSON.stringify(sentEmails);
			// Once in the text version, once in the HTML one.
			expect(message).toContain('2 × Accord vins');
			expect(message).toContain('Accord vins × 2');
		}
	});

	it('says an Extra is sold out by its French name to an English reader', async () => {
		const { ExtraSoldOutError } = await import('../../src/lib/server/services/event-extras');
		expect(new ExtraSoldOutError('Accord vins', '').messageEn).toBe('“Accord vins” is no longer available in sufficient quantity.');
	});
});

describe('half-written programme lines', () => {
	const collaborators = [
		{ talentId: '', name: 'Maison Dupont', role: '', roleEn: '' },
		{ talentId: '', name: 'Chef Laurent', role: 'Chef invité', roleEn: 'Guest chef' },
		{ talentId: '', name: 'Studio A', role: 'Décor', roleEn: '' },
	];
	const timings = [
		{ label: '', time: '19 h 00', labelEn: '' },
		{ label: 'Dîner', time: '20 h 00', labelEn: 'Dinner' },
		{ label: 'Accueil', time: '19 h 30', labelEn: '' },
	];

	it('are saved, read again, and left out of the public page until complete', async () => {
		const { event } = await seedEvent();
		const result = await act('updateEvent', event.id, {
			collaborators: JSON.stringify(collaborators),
			timings: JSON.stringify(timings),
		});
		expect(result).toMatchObject({ success: expect.any(String) });

		const row = await savedRow(event.id);
		expect(JSON.parse(row.collaborators!)).toEqual(collaborators);
		expect(JSON.parse(row.timings!)).toEqual(timings);

		const { view } = await publicPage(event.id);
		expect(view('en').credits).toEqual([
			{ name: 'Chef Laurent', role: 'Guest chef', href: null },
			{ name: 'Studio A', role: 'Décor', href: null },
		]);
		expect(view('fr').credits.map((c) => c.role)).toEqual(['Chef invité', 'Décor']);
		expect(view('en').timings).toEqual([
			{ label: 'Dinner', time: '20 h 00' },
			{ label: 'Accueil', time: '19 h 30' },
		]);
		expect(view('fr').timings.map((t) => t.label)).toEqual(['Dîner', 'Accueil']);
	});
});

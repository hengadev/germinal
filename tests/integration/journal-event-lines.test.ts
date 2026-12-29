// @vitest-environment node
/** What is done to an Event is kept in the Journal: publication, prices, places, the team. */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { asc, eq, inArray } from 'drizzle-orm';
import { auditLog, events, eventSessions, staffRoles, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';
import type { PricingPayload } from '../../src/lib/types/pricing-editor';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isDevelopment: () => true,
}));

const { createEvent, updateEvent } = await import('../../src/lib/server/services/events');
const { savePricing } = await import('../../src/lib/server/services/service-pricing');
const { saveExtras } = await import('../../src/lib/server/services/event-extras');
const { saveServiceSeatings } = await import('../../src/lib/server/services/event-schedule');
const { readJournal } = await import('../../src/lib/server/services/journal');
const { sentenceText } = await import('../../src/lib/utils/journal');
const staffRoute = await import('../../src/routes/api/admin/events/[id]/staff/+server');
const assignmentRoute = await import('../../src/routes/api/admin/events/[id]/staff/[userId]/+server');

let admin: string;

beforeEach(async () => {
	await setupTestDatabase();
	await testDb.delete(auditLog);
	await testDb.delete(users);
	// Roles outlive a file: these are this one's.
	await testDb.delete(staffRoles).where(inArray(staffRoles.name, ['Accueil du soir', 'Bar du soir']));
	admin = (await account('Ada', 'Martin', 'admin')).id;
});

afterAll(async () => {
	await closeTestDatabase();
});

async function account(firstName: string, lastName: string, role: 'admin' | 'staff') {
	const [user] = await testDb
		.insert(users)
		.values({ email: `${firstName.toLowerCase()}@example.com`, passwordHash: '!', firstName, lastName, role })
		.returning();
	return user;
}

async function seedEvent(visibility: 'draft' | 'private' | 'public' = 'public', titleFr = 'Table d’hiver') {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: titleFr,
			titleFr,
			startDate: new Date('2099-01-01T00:00:00Z'),
			endDate: new Date('2099-12-31T23:59:59Z'),
			venueCapacity: 20,
			visibility,
		})
		.returning();
	return event;
}

/** A Seating at 20 h 30 in Paris, on a Service of its own. */
async function seedSeating(eventId: string, day: number, price: number | null = 8500) {
	const date = `2099-06-${String(day).padStart(2, '0')}`;
	const [startTime, endTime] = [new Date(`${date}T18:30:00Z`), new Date(`${date}T20:30:00Z`)];
	const serviceId = await seedServiceForSession(testDb, eventId, startTime, endTime, { priceAmount: price });
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId, serviceId, startTime, endTime, totalCapacity: 20, availableCapacity: 20 })
		.returning();
	return { serviceId, seatingId: seating.id as string };
}

const lines = async () =>
	(await testDb.select().from(auditLog).orderBy(asc(auditLog.createdAt), asc(auditLog.action))).map((line) => ({
		action: line.action,
		by: line.adminId,
		entityId: line.entityId,
		metadata: line.metadata,
	}));

/** What the page says, oldest first, with no-break spaces written as spaces. */
const said = async () =>
	(await readJournal({ par: '', type: '' })).entries.map((entry) => sentenceText(entry.sentence).replace(/\s/g, ' ')).reverse();

describe('the publication of an Event', () => {
	it('keeps each change, and nothing when nothing changed', async () => {
		const event = await seedEvent('draft');
		const publication = { visibility: 'public' as const, isSpotlight: false, isPortfolio: false };

		await updateEvent(event.id, publication, { actorId: admin });
		await updateEvent(event.id, publication, { actorId: admin });
		await updateEvent(event.id, { titleFr: 'Table d’hiver' }, { actorId: admin });

		expect(await lines()).toEqual([
			{ action: 'event.publication', by: admin, entityId: event.id, metadata: { before: 'draft', after: 'public' } },
		]);
		expect(await said()).toEqual(['Table d’hiver : Brouillon → Public']);
	});

	it('says who took the place « à la une », and what a taking back removes', async () => {
		const first = await seedEvent('public', 'Bal d’été');
		const second = await seedEvent('public');
		await updateEvent(first.id, { isSpotlight: true }, { actorId: admin });
		await updateEvent(second.id, { isSpotlight: true }, { actorId: admin });
		await updateEvent(second.id, { visibility: 'draft', isSpotlight: false }, { actorId: admin });

		expect((await lines()).map((line) => line.metadata)).toEqual([
			{ enabled: true },
			{ enabled: true, replacedEventId: first.id },
			{ before: 'public', after: 'draft' },
			{ enabled: false },
		]);
		const page = await said();
		expect(page.slice(0, 2)).toEqual([
			'Bal d’été mis à la une',
			'Table d’hiver mis à la une, à la place de : Bal d’été',
		]);
		// Two lines of one save, of the same instant: in either order.
		expect(page.slice(2).sort()).toEqual(['Table d’hiver : Public → Brouillon', 'Table d’hiver retiré de la une']);
	});

	it('keeps the Portfolio', async () => {
		const event = await seedEvent('public');
		const startTime = new Date('2020-06-01T18:00:00Z');
		const serviceId = await seedServiceForSession(testDb, event.id, startTime, startTime);
		await testDb
			.insert(eventSessions)
			.values({ eventId: event.id, serviceId, startTime, endTime: new Date('2020-06-01T20:00:00Z'), totalCapacity: 20, availableCapacity: 20 });

		await updateEvent(event.id, { isPortfolio: true }, { actorId: admin });
		await updateEvent(event.id, { isPortfolio: false }, { actorId: admin });

		expect(await said()).toEqual(['Table d’hiver ajouté au Portfolio', 'Table d’hiver retiré du Portfolio']);
	});

	it('keeps an Event created public, not one created a Draft', async () => {
		const input = { titleEn: 'New', titleFr: 'Nouveau', startDate: new Date('2099-01-01'), endDate: new Date('2099-01-02') };
		await createEvent({ ...input, visibility: 'draft' } as never, { actorId: admin });
		await createEvent({ ...input, visibility: 'public' } as never, { actorId: admin });

		expect((await lines()).map((line) => line.metadata)).toEqual([{ before: null, after: 'public' }]);
		expect(await said()).toEqual(['Nouveau créé : Public']);
	});

	it('is saved when the Journal refuses the line', async () => {
		const event = await seedEvent('draft');

		// No such account: the database refuses the line.
		await updateEvent(event.id, { visibility: 'public' }, { actorId: crypto.randomUUID() });

		const [saved] = await testDb.select().from(events).where(eq(events.id, event.id));
		expect(saved.visibility).toBe('public');
		expect(await lines()).toEqual([]);
	});
});

describe('the prices of an Event', () => {
	const pricing = (serviceIds: string[], priceAmount: number): PricingPayload => ({
		menus: [],
		services: serviceIds.map((serviceId) => ({ serviceId, menuKey: null, drinkCardKey: null, priceAmount, clearLegacyPrices: false })),
	});

	it('writes one line for the twelve Seatings that one save reprices', async () => {
		const event = await seedEvent();
		const seatings = [];
		for (let day = 1; day <= 12; day++) seatings.push(await seedSeating(event.id, day));
		const ids = seatings.map((seating) => seating.serviceId);

		await savePricing(event.id, pricing(ids, 9500), { actorId: admin });
		await savePricing(event.id, pricing(ids, 9500), { actorId: admin });

		const written = await lines();
		expect(written).toHaveLength(1);
		expect(written[0]).toMatchObject({
			action: 'event.prices',
			metadata: { changes: [{ before: { amount: 8500, currency: 'EUR' }, after: { amount: 9500, currency: 'EUR' } }] },
		});
		expect(await said()).toEqual(['Table d’hiver : prix 85,00 € → 95,00 € · 12 séances']);
	});

	it('gives the hour of the only Seating, and « aucun » before the first price', async () => {
		const event = await seedEvent();
		const { serviceId } = await seedSeating(event.id, 10, null);

		await savePricing(event.id, pricing([serviceId], 9500), { actorId: admin });

		expect(await said()).toEqual(['Table d’hiver : prix aucun → 95,00 € · 10 juin 2099, 20 h 30']);
	});

	it('writes nothing for a Draft', async () => {
		const event = await seedEvent('draft');
		const { serviceId } = await seedSeating(event.id, 10);

		await savePricing(event.id, pricing([serviceId], 9500), { actorId: admin });

		expect(await lines()).toEqual([]);
	});

	it('writes one line per extra whose price changed', async () => {
		const event = await seedEvent();
		const extra = (id: string | null, key: string, nameFr: string, priceAmount: number) => ({
			key, id, nameFr, nameEn: nameFr, descriptionEn: null, descriptionFr: null, priceAmount, unit: 'per_person' as const, stock: null, active: true,
		});
		const { extraIds } = await saveExtras(event.id, { extras: [extra(null, 'a', 'Accord', 3000), extra(null, 'b', 'Atelier', 1000)] }, { actorId: admin });

		await saveExtras(event.id, { extras: [extra(extraIds.a, 'a', 'Accord', 3500), extra(extraIds.b, 'b', 'Atelier', 1000)] }, { actorId: admin });

		expect((await lines()).map((line) => line.action)).toEqual(['event.extra_price']);
		expect(await said()).toEqual(['Table d’hiver : prix de l’extra « Accord » 30,00 € → 35,00 €']);
	});
});

describe('the places of an Event', () => {
	const seatingsOf = (serviceId: string, seatingId: string, capacityOverride: number | null) => [
		{
			serviceId,
			defaultDurationMinutes: 120,
			seatings: [
				{
					startMinutes: 20 * 60 + 30,
					endMinutes: 22 * 60 + 30,
					seating: {
						id: seatingId, start: '20:30', end: '22:30', titleEn: null, titleFr: null, descriptionEn: null, descriptionFr: null,
						capacityOverride, published: true, allowWaitlist: false, badgeType: 'none' as const,
					},
				},
			],
		},
	];

	it('writes one line when the room changes, however many Seatings follow it', async () => {
		const event = await seedEvent();
		for (let day = 1; day <= 3; day++) await seedSeating(event.id, day);

		await saveServiceSeatings(event.id, [], 30, { actorId: admin });
		await saveServiceSeatings(event.id, [], 30, { actorId: admin });

		expect((await lines()).map((line) => line.action)).toEqual(['event.seats']);
		expect(await said()).toEqual(['Table d’hiver : places 20 → 30 · 3 séances']);
	});

	it('gives the hour of the one Seating given its own places', async () => {
		const event = await seedEvent();
		const { serviceId, seatingId } = await seedSeating(event.id, 10);

		await saveServiceSeatings(event.id, seatingsOf(serviceId, seatingId, 12), undefined, { actorId: admin });
		await saveServiceSeatings(event.id, seatingsOf(serviceId, seatingId, 12), undefined, { actorId: admin });

		expect((await lines()).map((line) => line.metadata)).toEqual([{ changes: [{ before: 20, after: 12 }], seatingIds: [seatingId] }]);
		expect(await said()).toEqual(['Table d’hiver : places 20 → 12 · 10 juin 2099, 20 h 30']);
	});

	it('writes nothing for a Draft', async () => {
		const event = await seedEvent('draft');
		await seedSeating(event.id, 10);

		await saveServiceSeatings(event.id, [], 30, { actorId: admin });

		expect(await lines()).toEqual([]);
	});
});

describe('the team of an Event', () => {
	const send = (handler: unknown, params: Record<string, string>, method: string, body?: unknown) =>
		(handler as (event: unknown) => Promise<Response>)({
			locals: { user: { id: admin, role: 'admin' } },
			params,
			request: new Request('http://x/', { method, body: body ? JSON.stringify(body) : undefined }),
		});

	it('keeps a role given, changed, adjusted and taken away, with no name in the line', async () => {
		const event = await seedEvent();
		const clerk = await account('Marc', 'Duval', 'staff');
		const [hall] = await testDb.insert(staffRoles).values({ name: 'Accueil du soir', permissions: [] }).returning();
		const [bar] = await testDb.insert(staffRoles).values({ name: 'Bar du soir', permissions: [] }).returning();
		const at = { id: event.id };
		const who = { userId: clerk.id };

		await send(staffRoute.POST, at, 'POST', { ...who, staffRoleId: hall.id, notify: false });
		await send(staffRoute.PATCH, at, 'PATCH', { ...who, staffRoleId: bar.id });
		await send(staffRoute.PATCH, at, 'PATCH', { ...who, staffRoleId: bar.id });
		await send(staffRoute.PATCH, at, 'PATCH', { ...who, permissions: [] });
		const { STAFF_PERMISSIONS } = await import('../../src/lib/staff/permissions');
		await send(staffRoute.PATCH, at, 'PATCH', { ...who, permissions: [STAFF_PERMISSIONS[0]] });
		await send(assignmentRoute.DELETE, { ...at, ...who }, 'DELETE');
		await send(assignmentRoute.DELETE, { ...at, ...who }, 'DELETE');

		const written = await lines();
		expect(written.map(({ action, metadata }) => [action, metadata])).toEqual([
			['event_staff.assign', { userId: clerk.id, role: 'Accueil du soir' }],
			['event_staff.change_role', { userId: clerk.id, role: { before: 'Accueil du soir', after: 'Bar du soir' } }],
			['event_staff.adjust', { userId: clerk.id }],
			['event_staff.remove', { userId: clerk.id, role: 'Bar du soir' }],
		]);
		expect(JSON.stringify(written)).not.toMatch(/Marc|Duval|example\.com/);
		expect(await said()).toEqual([
			'Rôle « Accueil du soir » donné à Marc Duval · Table d’hiver',
			'Rôle de Marc Duval changé : Accueil du soir → Bar du soir · Table d’hiver',
			'Droits de Marc Duval ajustés · Table d’hiver',
			'Rôle « Bar du soir » retiré à Marc Duval · Table d’hiver',
		]);
	});
});

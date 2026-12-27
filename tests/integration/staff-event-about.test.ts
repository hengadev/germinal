// @vitest-environment node
/**
 * The head of the Event page and « Mes événements »: what the loaders send before, during and
 * after the Day, on the Event's clock, and never a Guest outside it.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, eventStaff, reservations, staffRoles, tasks, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
	},
	isStripeEnabled: () => false,
	isBrevoConfigured: () => false,
}));

beforeEach(async () => {
	await setupTestDatabase();
});

afterEach(() => {
	vi.useRealTimers();
});

afterAll(async () => {
	await closeTestDatabase();
});

/** Only the clock is moved: the database keeps its own timers. */
const at = (instant: string) => vi.useFakeTimers({ now: new Date(instant), toFake: ['Date'] });

/** An Event served on the evening of 25 December (19 h 00 and 21 h 15) on its own clock. */
async function seed(timeZone: 'Europe/Paris' | 'Europe/London', more: Partial<typeof events.$inferInsert> = {}) {
	const offset = timeZone === 'Europe/Paris' ? 1 : 0;
	const hour = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 25, h - offset, m));
	const [event] = await testDb
		.insert(events)
		.values({
			titleFr: 'Table d’hiver',
			startDate: hour(19),
			endDate: hour(23),
			visibility: 'public',
			timeZone,
			venueNameFr: 'La Halle',
			streetAddressFr: '12 rue des Lilas',
			postalCode: '75011',
			cityFr: 'Paris',
			...more,
		})
		.returning();
	const seatings = [];
	for (const [start, end] of [[hour(19), hour(21)], [hour(21, 15), hour(23)]]) {
		const serviceId = await seedServiceForSession(testDb, event.id, start, end);
		const [seating] = await testDb
			.insert(eventSessions)
			.values({ eventId: event.id, serviceId, startTime: start, endTime: end, totalCapacity: 20, availableCapacity: 17 })
			.returning();
		seatings.push(seating);
	}
	const [staffUser] = await testDb
		.insert(users)
		.values({ email: `s-${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'R', passwordHash: 'x', role: 'staff' })
		.returning();
	const [role] = await testDb.select().from(staffRoles).where(eq(staffRoles.name, 'Responsable'));
	await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: role.id });
	await testDb.insert(reservations).values({
		eventSessionId: seatings[0].id,
		guestName: 'Greta Olsen',
		guestEmail: 'greta@example.com',
		quantity: 3,
		status: 'confirmed',
		totalAmount: 5000,
		depositAmount: 5000,
		balanceAmount: 0,
		currency: 'EUR',
		accessToken: `tok_${crypto.randomUUID()}`,
		expiresAt: hour(10),
	});
	return { event, staffUser };
}

type User = Awaited<ReturnType<typeof seed>>['staffUser'];

async function eventPage(user: User, eventId: string) {
	const { load } = await import('../../src/routes/(staff)/staff/events/[id]/+page.server');
	return (await load({ locals: { user }, params: { id: eventId }, url: new URL('http://x') } as never)) as any;
}

async function myEvents(user: User) {
	const { load } = await import('../../src/routes/(staff)/staff/+page.server');
	return (await load({ locals: { user }, url: new URL('http://x/staff?liste') } as never)) as any;
}

function expectNoGuest(data: unknown) {
	const sent = JSON.stringify(data);
	expect(sent).not.toContain('Greta');
	expect(sent).not.toContain('greta@');
	expect(sent).not.toMatch(/"(quantity|remaining|arrived|guests)"/);
}

describe('the Event page', () => {
	it('gives the dates, the hours of each meal and the place', async () => {
		at('2026-12-20T12:00:00Z');
		const { event, staffUser } = await seed('Europe/Paris');

		const data = await eventPage(staffUser, event.id);

		expect(data.about).toEqual({
			days: [{ date: '2026-12-25', meals: [{ kind: 'dinner', times: ['19:00', '21:15'] }] }],
			place: ['La Halle', '12 rue des Lilas', '75011 Paris'],
			moment: 'before',
		});
		expect(data.arrivees).toBeNull();
		expect(data.aujourdhui).toBeNull();
		expectNoGuest(data);
	});

	it('falls back on the location when there is no address', async () => {
		at('2026-12-20T12:00:00Z');
		const { event, staffUser } = await seed('Europe/Paris', {
			venueNameFr: null,
			streetAddressFr: null,
			postalCode: null,
			cityFr: null,
			locationFr: 'Montreuil',
		});

		expect((await eventPage(staffUser, event.id)).about.place).toEqual(['Montreuil']);
	});

	// The same instant is read differently on the two clocks: the Day of the 25th ends at
	// 6 h 00 on the 26th where the Event is, whatever the server says.
	it.each([
		['Europe/Paris', 'after'],
		['Europe/London', 'during'],
	] as const)('at 5 h 30 UTC on the 26th, in %s, says « %s »', async (zone, moment) => {
		at('2026-12-26T05:30:00Z');
		const { event, staffUser } = await seed(zone);

		const data = await eventPage(staffUser, event.id);

		expect(data.about.moment).toBe(moment);
		expect(data.about.days[0].meals[0].times).toEqual(['19:00', '21:15']);
		if (moment === 'after') {
			expect(data.arrivees).toBeNull();
			expectNoGuest(data);
		} else expect(JSON.stringify(data.arrivees)).toContain('Greta');
	});

	it.each([
		['Europe/Paris', 'during'],
		['Europe/London', 'before'],
	] as const)('at 23 h 30 UTC on the 24th, in %s, says « %s »', async (zone, moment) => {
		at('2026-12-24T23:30:00Z');
		const { event, staffUser } = await seed(zone);

		const data = await eventPage(staffUser, event.id);

		expect(data.about.moment).toBe(moment);
		if (moment === 'before') expectNoGuest(data);
	});

	it('counts the tasks left to do, for whoever has the Tasks permission', async () => {
		at('2026-12-20T12:00:00Z');
		const { event, staffUser } = await seed('Europe/Paris');
		await testDb.insert(tasks).values({ eventId: event.id, assignedTo: staffUser.id, createdBy: staffUser.id, title: 'Vins' });

		expect((await eventPage(staffUser, event.id)).openTasks).toBe(1);

		await testDb.update(eventStaff).set({ withdrawnPermissions: ['tasks'] });
		expect((await eventPage(staffUser, event.id)).openTasks).toBe(0);
	});
});

describe('« Mes événements »', () => {
	it.each([
		['2026-12-20T12:00:00Z', 'upcoming', 'upcoming'],
		['2026-12-24T23:30:00Z', 'now', 'upcoming'],
		['2026-12-26T05:30:00Z', 'past', 'now'],
		['2026-12-28T12:00:00Z', 'past', 'past'],
	])('at %s, groups the Event of Paris as %s and that of London as %s', async (instant, paris, london) => {
		at(instant);
		for (const [zone, when] of [['Europe/Paris', paris], ['Europe/London', london]] as const) {
			await setupTestDatabase();
			const { staffUser } = await seed(zone);
			const { assignments } = await myEvents(staffUser);
			expect(assignments.map((a: any) => a.when)).toEqual([when]);
			expectNoGuest(assignments);
		}
	});

	it('says which Event is a draft, and keeps one without any date among those to come', async () => {
		at('2026-12-20T12:00:00Z');
		const { staffUser } = await seed('Europe/Paris');
		const [draft] = await testDb.insert(events).values({ titleFr: 'Printemps' }).returning();
		const [role] = await testDb.select().from(staffRoles).where(eq(staffRoles.name, 'Bar'));
		await testDb.insert(eventStaff).values({ eventId: draft.id, userId: staffUser.id, staffRoleId: role.id });

		const { assignments } = await myEvents(staffUser);

		expect(assignments.map((a: any) => [a.event.titleFr, a.event.visibility, a.when])).toEqual([
			['Table d’hiver', 'public', 'upcoming'],
			['Printemps', 'draft', 'upcoming'],
		]);
	});
});

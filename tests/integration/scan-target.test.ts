// @vitest-environment node
/**
 * Issue 034 — scanTargetsFor lists the Events whose Day is under way and
 * where the user holds scan_check_in (Admins: every Event), for the
 * floating Scan button's overlay.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventDays, eventStaff, staffRoles, users } from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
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
}));

beforeEach(async () => {
	await setupTestDatabase();
});

afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';

async function seed() {
	const run = crypto.randomUUID();
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner A',
			titleFr: 'Dîner A',
			startDate: new Date('2099-06-01T19:00:00Z'),
			endDate: new Date('2099-06-01T22:00:00Z'),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const [staffUser] = await testDb
		.insert(users)
		.values({ email: `staff-${run}@example.com`, firstName: 'S', lastName: 'Taff', passwordHash: 'x', role: 'staff' })
		.returning();
	return { event, staffUser };
}

async function roleId(name: string): Promise<string> {
	const [role] = await testDb.select({ id: staffRoles.id }).from(staffRoles).where(eq(staffRoles.name, name));
	if (!role) throw new Error(`Missing seeded role ${name}`);
	return role.id;
}

describe('scanTargetsFor', () => {
	it('lists the Event whose Day is under way, where the user may scan', async () => {
		const { event, staffUser } = await seed();
		const now = new Date();
		await testDb.insert(eventDays).values({ eventId: event.id, date: dayOf(now, ZONE) });
		const porte = await roleId('Porte'); // scan_check_in
		await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: porte });

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.scanTargetsFor(staffUser, now)).toEqual([
			{ eventId: event.id, title: 'Dîner A' }
		]);
	});

	it('lists two Events with a Day under way, in list order', async () => {
		const { staffUser } = await seed();
		const now = new Date();
		const [eventB] = await testDb
			.insert(events)
			.values({
				titleEn: 'Dinner B',
				titleFr: 'Dîner B',
				startDate: new Date('2099-06-08T19:00:00Z'),
				endDate: new Date('2099-06-08T22:00:00Z'),
				visibility: 'public',
				timeZone: ZONE
			})
			.returning();
		const { event: eventA } = { event: (await testDb.select().from(events).where(eq(events.titleFr, 'Dîner A')))[0] };
		for (const ev of [eventA, eventB]) {
			await testDb.insert(eventDays).values({ eventId: ev.id, date: dayOf(now, ZONE) });
		}
		const porte = await roleId('Porte');
		await testDb.insert(eventStaff).values([
			{ eventId: eventA.id, userId: staffUser.id, staffRoleId: porte },
			{ eventId: eventB.id, userId: staffUser.id, staffRoleId: porte }
		]);

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.scanTargetsFor(staffUser, now)).toEqual([
			{ eventId: eventA.id, title: 'Dîner A' },
			{ eventId: eventB.id, title: 'Dîner B' }
		]);
	});

	it('is empty during a Day without the scan_check_in permission', async () => {
		const { event, staffUser } = await seed();
		const now = new Date();
		await testDb.insert(eventDays).values({ eventId: event.id, date: dayOf(now, ZONE) });
		const bar = await roleId('Bar'); // tasks only
		await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: bar });

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.scanTargetsFor(staffUser, now)).toEqual([]);
	});

	it('is empty with no Day under way', async () => {
		const { event, staffUser } = await seed();
		const now = new Date();
		await testDb.insert(eventDays).values({ eventId: event.id, date: '2100-01-01' });
		const porte = await roleId('Porte');
		await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: porte });

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.scanTargetsFor(staffUser, now)).toEqual([]);
	});

	it('gives an Admin every Event with a Day under way', async () => {
		const { event, staffUser } = await seed();
		const now = new Date();
		await testDb.insert(eventDays).values({ eventId: event.id, date: dayOf(now, ZONE) });
		const [admin] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'A', lastName: 'Dmin', passwordHash: 'x', role: 'admin' })
			.returning();

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.scanTargetsFor(admin, now)).toEqual([
			{ eventId: event.id, title: 'Dîner A' }
		]);
		// The staff user has no assignment at all: nothing to scan.
		expect(await svc.scanTargetsFor(staffUser, now)).toEqual([]);
	});
});

describe('headerActionTargetsFor', () => {
	async function admin() {
		const [user] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'A', lastName: 'Dmin', passwordHash: 'x', role: 'admin' })
			.returning();
		return user;
	}

	it('gives an Admin every shortcut on an Event whose Day is under way', async () => {
		const { event } = await seed();
		const now = new Date();
		await testDb.insert(eventDays).values({ eventId: event.id, date: dayOf(now, ZONE) });

		const svc = await import('../../src/lib/server/services/staff-portal');
		const target = { eventId: event.id, title: 'Dîner A' };
		expect(await svc.headerActionTargetsFor(await admin(), now)).toEqual({
			invite: [target],
			closeBookings: [target],
			walkIn: [target]
		});
	});

	it('offers an Admin no walk-in on an Event whose Days are all to come, and nothing once they are over', async () => {
		const { event } = await seed();
		const [past] = await testDb
			.insert(events)
			.values({ titleFr: 'Passé', titleEn: 'Past', startDate: new Date('2000-01-01T19:00:00Z'), visibility: 'public', timeZone: ZONE })
			.returning();
		await testDb.insert(eventDays).values([
			{ eventId: event.id, date: '2100-01-01' },
			{ eventId: past.id, date: '2000-01-01' }
		]);

		const svc = await import('../../src/lib/server/services/staff-portal');
		const target = { eventId: event.id, title: 'Dîner A' };
		expect(await svc.headerActionTargetsFor(await admin(), new Date())).toEqual({
			invite: [target],
			closeBookings: [target],
			walkIn: []
		});
	});

	it('offers a Staff member nothing their Staff Role does not hold', async () => {
		const { event, staffUser } = await seed();
		const now = new Date();
		await testDb.insert(eventDays).values({ eventId: event.id, date: dayOf(now, ZONE) });
		const bar = await roleId('Bar'); // tasks only
		await testDb.insert(eventStaff).values({ eventId: event.id, userId: staffUser.id, staffRoleId: bar });

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.headerActionTargetsFor(staffUser, now)).toEqual({ invite: [], closeBookings: [], walkIn: [] });
	});
});

// The launch screen of the Admin and Staff apps stays out during a Day of
// one of the user's Events.
describe('hasDayUnderWay', () => {
	const DAY = '2099-06-01';
	const at = (wallClock: string) => new Date(`${wallClock}+02:00`); // Paris, summer

	async function assigned(roleName: string) {
		const { event, staffUser } = await seed();
		await testDb.insert(eventDays).values({ eventId: event.id, date: DAY });
		await testDb
			.insert(eventStaff)
			.values({ eventId: event.id, userId: staffUser.id, staffRoleId: await roleId(roleName) });
		return staffUser;
	}

	it('is true from midnight of the Day to 6 a.m. the next morning', async () => {
		const staffUser = await assigned('Bar'); // tasks only: no permission is needed
		const svc = await import('../../src/lib/server/services/staff-portal');

		expect(await svc.hasDayUnderWay(staffUser, at('2099-05-31T23:59:00'))).toBe(false);
		expect(await svc.hasDayUnderWay(staffUser, at('2099-06-01T00:00:00'))).toBe(true);
		expect(await svc.hasDayUnderWay(staffUser, at('2099-06-01T20:30:00'))).toBe(true);
		expect(await svc.hasDayUnderWay(staffUser, at('2099-06-02T05:59:00'))).toBe(true);
		expect(await svc.hasDayUnderWay(staffUser, at('2099-06-02T06:00:00'))).toBe(false);
	});

	it('is false for a Staff member during a Day of an Event that is not theirs', async () => {
		const { event, staffUser } = await seed();
		await testDb.insert(eventDays).values({ eventId: event.id, date: DAY });

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.hasDayUnderWay(staffUser, at('2099-06-01T20:30:00'))).toBe(false);
	});

	it('is true for an Admin during a Day of any Event', async () => {
		const { event } = await seed();
		await testDb.insert(eventDays).values({ eventId: event.id, date: DAY });
		const [admin] = await testDb
			.insert(users)
			.values({ email: `admin-${crypto.randomUUID()}@example.com`, firstName: 'A', lastName: 'Dmin', passwordHash: 'x', role: 'admin' })
			.returning();

		const svc = await import('../../src/lib/server/services/staff-portal');
		expect(await svc.hasDayUnderWay(admin, at('2099-06-01T20:30:00'))).toBe(true);
		expect(await svc.hasDayUnderWay(admin, at('2099-06-03T20:30:00'))).toBe(false);
	});
});

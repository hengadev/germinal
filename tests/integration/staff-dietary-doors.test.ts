// @vitest-environment node
/**
 * The text of a diet is health data: every answer that leaves the server for a
 * Staff member is read whole, for each starting Staff Role, and looked through
 * for it. Without the permission, the guest list only says that something was
 * declared. The copy that stays on the phone never says more, whatever the permission.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import {
	events,
	eventDays,
	eventServices,
	eventSessions,
	eventStaff,
	reservations,
	staffRoles,
	users,
} from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import { effectivePermissions } from '../../src/lib/staff/access';
import { STARTING_STAFF_ROLES } from '../../src/lib/staff/permissions';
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
const DIET = 'Allergie au sésame';

async function seed(permissions: string[]) {
	const now = new Date();
	const today = dayOf(now, ZONE);
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${today}T19:00:00Z`),
			endDate: new Date(`${today}T22:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const [day] = await testDb.insert(eventDays).values({ eventId: event.id, date: today }).returning();
	const [service] = await testDb
		.insert(eventServices)
		.values({ dayId: day.id, kind: 'dinner', defaultSeatingDurationMinutes: 120 })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: service.id,
			startTime: new Date(`${today}T19:00:00Z`),
			endTime: new Date(`${today}T21:00:00Z`),
		})
		.returning();
	const [ticket] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id,
			guestEmail: 'alice@example.com',
			guestName: 'Alice Martin',
			quantity: 3,
			totalAmount: 7500,
			depositAmount: 7500,
			balanceAmount: 0,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(now.getTime() + 3600 * 1000),
			dietaryRequirements: DIET,
			dietaryConsentAt: now,
		})
		.returning();
	const [role] = await testDb
		.insert(staffRoles)
		.values({ name: `Role ${crypto.randomUUID()}`, permissions })
		.returning();
	const [user] = await testDb
		.insert(users)
		.values({
			email: `staff-${crypto.randomUUID()}@example.com`,
			firstName: 'Nora',
			lastName: 'Salle',
			passwordHash: 'x',
			role: 'staff',
		})
		.returning();
	await testDb.insert(eventStaff).values({ eventId: event.id, userId: user.id, staffRoleId: role.id });
	return { event, ticket, user };
}

/** What each door answers to this person, as sent: a refusal is an answer too. */
async function answers({ event, ticket, user }: Awaited<ReturnType<typeof seed>>) {
	const page = await import('../../src/routes/(staff)/staff/events/[id]/+page.server');
	const snapshot = await import('../../src/routes/(staff)/staff/events/[id]/snapshot/+server');
	const url = new URL(`http://staff.localhost/staff/events/${event.id}`);
	const base = { locals: { user }, params: { id: event.id }, url };
	const act = (name: 'scan' | 'scanCheckIn' | 'checkIn', fields: Record<string, string>) => {
		const body = new FormData();
		for (const [key, value] of Object.entries(fields)) body.set(key, value);
		return page.actions[name]({ ...base, request: new Request(url, { method: 'POST', body }) } as never);
	};
	const read = async () => JSON.stringify(await page.load(base as never));
	const copy = async () => {
		try {
			return await (await snapshot.GET(base as never)).text();
		} catch (refusal) {
			return JSON.stringify(refusal);
		}
	};
	return {
		// The list, the Cuisine tab and the search by name all read this one answer.
		page: await read(),
		scan: JSON.stringify(await act('scan', { token: ticket.accessToken })),
		copy: await copy(),
		scanCheckIn: JSON.stringify(await act('scanCheckIn', { reservationId: ticket.id, guests: '1' })),
		checkIn: JSON.stringify(await act('checkIn', { reservationId: ticket.id, guests: '2' })),
		scanWhenAllIn: JSON.stringify(await act('scan', { token: ticket.accessToken })),
		pageAgain: await read(),
	};
}

describe('the text of a diet, door by door', () => {
	it.each(STARTING_STAFF_ROLES)('leaves the server for $name only with the permission', async (role) => {
		const held = effectivePermissions({ kind: 'assignment', rolePermissions: role.permissions });
		const sent = await answers(await seed(role.permissions));

		for (const [door, answer] of Object.entries(sent)) {
			if (door === 'copy' || !held.includes('dietary')) expect(answer, door).not.toContain('sésame');
		}
		// The doors this Role opens did answer with the party: the search above is not an empty one.
		const readsDiet = held.includes('dietary');
		if (readsDiet) expect(sent.page).toContain(DIET);
		if (held.includes('guest_list')) expect(sent.page).toContain('Alice Martin');
		if (held.includes('scan_check_in')) {
			expect(sent.scan).toContain('Alice Martin');
			expect(sent.scan.includes(DIET)).toBe(readsDiet);
			expect(sent.copy).toContain('Alice Martin');
			expect(sent.copy).not.toContain('dietaryRequirements');
			expect(JSON.parse(sent.copy).seatings[0].parties[0].dietaryDeclared).toBe(true);
		}
	});

	it('stays off the phone of an Admin too, who holds every permission', async () => {
		const seeded = await seed([]);
		const sent = await answers({ ...seeded, user: { ...seeded.user, role: 'admin' } });
		expect(sent.page).toContain(DIET);
		expect(sent.copy).not.toContain('sésame');
		expect(JSON.parse(sent.copy).seatings[0].parties[0]).toMatchObject({ guestName: 'Alice Martin', dietaryDeclared: true });
	});

	it('the scan and the copy on the phone say that something was declared, to who scans without the permission', async () => {
		const sent = await answers(await seed(['scan_check_in']));
		for (const answer of [sent.scan, sent.copy]) {
			expect(answer).not.toContain('sésame');
			expect(answer).toContain('dietaryDeclared');
		}
		expect(JSON.parse(sent.copy).seatings[0].parties[0].dietaryDeclared).toBe(true);
	});
});

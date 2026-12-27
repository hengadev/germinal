// @vitest-environment node
/**
 * Parties added on the spot: what the door is told once one is saved.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { events, eventSessions, reservations, users } from '../../src/lib/server/db/schema';
import { dayOf } from '../../src/lib/utils/event-time';
import { staffAccess } from '../../src/lib/staff/access';
import type { StaffPermission } from '../../src/lib/staff/permissions';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
}));
vi.mock('../../src/lib/server/services/stripe', () => ({ createCheckoutSession: vi.fn() }));

beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

const ZONE = 'Europe/Paris';
const today = dayOf(new Date(), ZONE);
const now = new Date(`${today}T18:30:00Z`);
/** The door's hours, in the winter or the summer of the day the tests run. */
const hour = (text: string) => text.replace(/\s/g, ' ');

const walkInService = () => import('../../src/lib/server/services/walk-ins');
const spot = () => import('../../src/lib/server/services/spot-parties');

async function person(firstName: string) {
	const [user] = await testDb
		.insert(users)
		.values({ email: `${crypto.randomUUID()}@example.com`, firstName, lastName: 'Porte', passwordHash: 'x', role: 'staff' })
		.returning();
	return user.id;
}

async function seed(capacity: number | null = 24) {
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Dinner',
			titleFr: 'Dîner',
			startDate: new Date(`${today}T18:00:00Z`),
			endDate: new Date(`${today}T21:00:00Z`),
			visibility: 'public',
			timeZone: ZONE,
		})
		.returning();
	const start = new Date(`${today}T18:00:00Z`);
	const end = new Date(`${today}T20:00:00Z`);
	const serviceId = await seedServiceForSession(testDb, event.id, start, end, { priceAmount: 8500 });
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime: start, endTime: end, totalCapacity: capacity, availableCapacity: capacity })
		.returning();
	return { event, seating, actorId: await person('Ana') };
}
type Seeded = Awaited<ReturnType<typeof seed>>;

function access(permissions: StaffPermission[]) {
	return staffAccess({ kind: 'assignment', rolePermissions: permissions }, [today], ZONE, now);
}
const porte = () => access(['guest_list', 'walk_in', 'manual_check_in']);

async function add(s: Seeded, quantity = 3, name = 'Ana Rivière') {
	const { createWalkIn } = await walkInService();
	const result = await createWalkIn({ access: porte(), eventId: s.event.id, seatingId: s.seating.id, name, quantity, actorId: s.actorId });
	if (!result.ok) throw new Error(result.error);
	return result.reservationId;
}
describe('what the door is told of a saved party', () => {
	it('says who, how many, for which meal, and what to collect', async () => {
		const s = await seed();
		const id = await add(s);
		const saved = await (await spot()).spotPartySaved(id);
		const at = new Intl.DateTimeFormat('fr-FR', { hour: 'numeric', minute: '2-digit', timeZone: ZONE })
			.format(s.seating.startTime)
			.replace(':', ' h ');
		expect(saved?.reservationId).toBe(id);
		expect(hour(saved!.message)).toBe(`Ana Rivière, 3 personnes : dîner de ${at}. 255,00 € à encaisser.`);
	});

	it('says that the Seating now holds more than it has places, with what others added', async () => {
		const s = await seed(4);
		await add(s, 2, 'Un Collègue');
		const saved = await (await spot()).spotPartySaved(await add(s, 3));
		expect(hour(saved!.message)).toMatch(/255,00 € à encaisser\. 5 personnes pour 4 places\.$/);
	});

	it('asks nothing for an invitation', async () => {
		const s = await seed(null);
		const { createCompOnTheSpot } = await import('../../src/lib/server/services/comps');
		const result = await createCompOnTheSpot({
			access: access(['guest_list', 'comp']),
			eventId: s.event.id,
			seatingId: s.seating.id,
			name: 'Invité Seul',
			quantity: 1,
			actorId: s.actorId,
		});
		const saved = await (await spot()).spotPartySaved((result as { reservationId: string }).reservationId);
		expect(hour(saved!.message)).toMatch(/^Invité Seul, 1 personne : dîner de \d+ h 00\.$/);
	});
});

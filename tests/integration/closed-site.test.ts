// @vitest-environment node
//
// The public site closed: only the tickets open. The addresses are read from the routes
// themselves, so that a page added later is closed too. Real test database; the routes are
// called through the hook.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { events, eventSessions, reservations } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

const env = vi.hoisted(() => ({ USE_MOCK_DATA: false, MAINTENANCE_MODE: false, PUBLIC_URL: 'https://germinalstudio.co' }));
const sent = vi.hoisted(() => vi.fn());

vi.mock('../../src/lib/server/env', () => ({
	env: Object.assign(env, { DATABASE_URL: TEST_DATABASE_URL }),
	config: { rateLimit: {} },
	isDevelopment: () => true,
	isBrevoConfigured: () => false,
	isTwilioEnabled: () => false,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(() => new Promise(() => {})) }));
vi.mock('../../src/lib/server/jobs/scheduler', () => ({ initJobScheduler: vi.fn(), stopJobScheduler: vi.fn() }));
vi.mock('../../src/lib/server/monitoring', () => ({ initMonitoring: vi.fn(), captureException: vi.fn() }));
vi.mock('../../src/lib/server/services/email', async (original) => ({
	...(await original<typeof import('../../src/lib/server/services/email')>()),
	sendTicketConfirmationEmail: sent,
	sendCancellationEmail: vi.fn(),
}));
vi.mock('../../src/lib/server/rate-limit', () => ({ checkRateLimit: vi.fn().mockResolvedValue({ status: 'allowed' }) }));

const SITE = 'https://germinalstudio.co';

/** Every route that answers something: its id, and an address that leads to it. */
function routes(dir = join(process.cwd(), 'src/routes'), id = ''): { id: string; path: string }[] {
	const entries = readdirSync(dir, { withFileTypes: true });
	const answers = entries.some((e) => /^\+(page(\.server)?|server)(@[^.]*)?\.(svelte|ts)$/.test(e.name));
	const path =
		id
			.split('/')
			.filter((part) => !part.startsWith('('))
			.map((part) => part.replace(/\[+\.*[^\]]+\]+/, 'x'))
			.join('/') || '/';
	return [
		...(answers ? [{ id: id || '/', path }] : []),
		...entries.filter((e) => e.isDirectory()).flatMap((e) => routes(join(dir, e.name), `${id}/${e.name}`)),
	];
}

/** What a guest with a ticket needs, and what the machines call. */
const OPEN = new Set([
	'/(public)/tickets/[token]',
	'/(public)/find-ticket',
	'/api/tickets/find',
	'/api/reservations/[token]/cancel',
	'/api/events/[id]/sessions/[sessionId]/calendar.ics',
	'/(public)/unsubscribe',
	'/(public)/newsletter/confirm',
	'/maintenance',
	'/api/health',
	'/metrics',
	'/api/webhooks/stripe',
]);

let handle: typeof import('../../src/hooks.server').handle;
let settings: typeof import('../../src/lib/server/services/site-settings');
let cache: typeof import('../../src/lib/server/cache');

beforeAll(async () => {
	({ handle } = await import('../../src/hooks.server'));
	settings = await import('../../src/lib/server/services/site-settings');
	cache = await import('../../src/lib/server/cache');
});
afterAll(async () => {
	await closeTestDatabase();
});
beforeEach(async () => {
	await setupTestDatabase();
	await settings.setMaintenanceMode(true);
	cache.cache.clear();
	env.MAINTENANCE_MODE = false;
	sent.mockReset();
});

/** What the hook answers: the route's own answer, or the maintenance page. */
async function ask(path: string, routeId: string | null, { data = false, method = 'GET' } = {}) {
	const url = new URL(path, SITE);
	try {
		const response = await handle({
			event: {
				url,
				route: { id: routeId },
				request: new Request(url, { method, headers: { origin: SITE } }),
				cookies: { get: () => undefined, set: vi.fn() },
				locals: {},
				isDataRequest: data,
				fetch: async () => new Response('<html>Germinal</html>', { headers: { 'content-type': 'text/html' } }),
			},
			resolve: async () => new Response('opened'),
		} as never);
		return response.status;
	} catch (thrown) {
		return (thrown as { status: number }).status;
	}
}

describe.each(['the switch', 'MAINTENANCE_MODE'])('the site closed by %s', (by) => {
	beforeEach(async () => {
		if (by === 'MAINTENANCE_MODE') {
			await settings.setMaintenanceMode(false);
			env.MAINTENANCE_MODE = true;
		}
	});

	it('opens the tickets and nothing else, on every route of the application', async () => {
		const all = routes();
		// The walk has found the application.
		expect(all.length).toBeGreaterThan(60);
		for (const id of OPEN) expect(all.map((route) => route.id)).toContain(id);

		for (const { id, path } of all) {
			const expected = OPEN.has(id) ? 200 : 503;
			expect.soft(await ask(path, id), id).toBe(expected);
			// A tab already open asks for the data of a page.
			expect.soft(await ask(path, id, { data: true }), `${id}, its data`).toBe(OPEN.has(id) ? 200 : 302);
		}
	});

	it('closes an address that no route answers', async () => {
		expect(await ask('/nothing', null)).toBe(503);
		expect(await ask('/tickets/x/more', null)).toBe(503);
		expect(await ask('/find-ticket/more', null)).toBe(503);
	});

	it('takes no booking', async () => {
		expect(await ask('/api/reservations/create', '/api/reservations/create', { method: 'POST' })).toBe(503);
		expect(await ask('/events/x/book/y', '/(public)/events/[id]/book/[sessionId]')).toBe(503);
		expect(await ask('/api/waitlist/join', '/api/waitlist/join', { method: 'POST' })).toBe(503);
	});
});

async function seed() {
	const startTime = new Date(Date.now() + 30 * 24 * 3600 * 1000);
	const endTime = new Date(startTime.getTime() + 3 * 3600 * 1000);
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: startTime, endDate: endTime, visibility: 'public', timeZone: 'Europe/Paris' })
		.returning();
	const serviceId = await seedServiceForSession(testDb, event.id, startTime, endTime);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({ eventId: event.id, serviceId, startTime, endTime, totalCapacity: 40, availableCapacity: 38 })
		.returning();
	const [party] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id,
			guestEmail: 'alice@example.com',
			guestName: 'Alice Martin',
			locale: 'fr',
			quantity: 2,
			totalAmount: 0,
			depositAmount: 0,
			balanceAmount: 0,
			currency: 'EUR',
			status: 'confirmed',
			accessToken: crypto.randomUUID().replace(/-/g, ''),
			expiresAt: new Date(Date.now() + 3600 * 1000),
		})
		.returning();
	return { event, seating, party };
}

describe('the ticket of a guest while the site is closed', () => {
	it('opens with its token, and not with a wrong one', async () => {
		const { party } = await seed();
		const { load } = await import('../../src/routes/(public)/tickets/[token]/+page.server');
		const data = await load({ params: { token: party.accessToken! } } as never);
		expect(data.reservation.guestName).toBe('Alice Martin');
		expect(data.qrCode).toMatch(/^data:image\/png/);
		await expect(load({ params: { token: 'wrong' } } as never)).rejects.toMatchObject({ status: 404 });
	});

	it('gives its calendar file', async () => {
		const { event, seating } = await seed();
		const { GET } = await import('../../src/routes/api/events/[id]/sessions/[sessionId]/calendar.ics/+server');
		const response = await GET({ params: { id: event.id, sessionId: seating.id }, locals: {} } as never);
		expect(await response.text()).toContain('BEGIN:VCALENDAR');
	});

	it('can be cancelled', async () => {
		const { party } = await seed();
		const { GET, POST } = await import('../../src/routes/api/reservations/[token]/cancel/+server');
		const event = { params: { token: party.accessToken! } } as never;
		expect(await (await GET(event)).json()).toMatchObject({ canCancel: true });
		expect((await POST(event)).status).toBe(200);
		const [after] = await testDb.select().from(reservations).where(eq(reservations.id, party.id));
		expect(after.status).toBe('cancelled');
		expect((await POST({ params: { token: 'wrong' } } as never)).status).toBe(404);
	});

	it('is sent again by « Retrouver mon billet », which says the same for an unknown address', async () => {
		await seed();
		const { POST } = await import('../../src/routes/api/tickets/find/+server');
		const find = async (email: string) => {
			const request = new Request(`${SITE}/api/tickets/find`, {
				method: 'POST',
				headers: { 'x-csrf-token': 't', 'content-type': 'application/json' },
				body: JSON.stringify({ email, honeypot: '' }),
			});
			const response = await POST({ request, getClientAddress: () => '127.0.0.1', locals: { csrfToken: 't' } } as never);
			return { status: response.status, body: await response.json() };
		};
		const known = await find('alice@example.com');
		expect(sent).toHaveBeenCalledOnce();
		expect(await find('nobody@example.com')).toEqual(known);
		expect(sent).toHaveBeenCalledOnce();
	});
});

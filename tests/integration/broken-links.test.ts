// @vitest-environment node
/**
 * A link to something that is gone, or a link that was cut: the page says that it does not
 * exist. When the database is out of reach, it must not say so: what it could not read is
 * still there, and « Réessayer » will show it.
 */
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactSubmissions, events, giftCards, talents } from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

/** Whether the database is out of reach. */
const down = vi.hoisted(() => ({ value: false }));
vi.mock('../../src/lib/server/db', () => ({
	db: new Proxy(testDb, {
		get(target, name) {
			if (down.value) throw new Error('Connection terminated unexpectedly');
			return Reflect.get(target, name);
		},
	}),
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/services/sms', () => ({ isTwilioEnabled: () => false }));

const UNKNOWN = '00000000-0000-4000-8000-000000000012';
const admin = { id: '00000000-0000-4000-8000-000000000001', email: 'admin@example.com', role: 'admin', createdAt: new Date() };

type Page = { load: (event: never) => unknown };
const PAGES: Record<string, () => Promise<Page>> = {
	'an Event, in Admin': () => import('../../src/routes/(admin)/admin/events/[id]/+page.server') as Promise<Page>,
	'an Event, in the staff app': () => import('../../src/routes/(staff)/staff/events/[id]/+page.server') as Promise<Page>,
	'a Reservation': () => import('../../src/routes/(admin)/admin/reservations/[id]/+page.server') as Promise<Page>,
	'a Guest': () => import('../../src/routes/(admin)/admin/clients/[key]/+page.server') as Promise<Page>,
	'a gift card': () => import('../../src/routes/(admin)/admin/cartes-cadeaux/[id]/+page.server') as Promise<Page>,
	'a Demande': () => import('../../src/routes/(admin)/admin/demandes/[id]/+page.server') as Promise<Page>,
	'a Talent': () => import('../../src/routes/(admin)/admin/talents/[id]/+page.server') as Promise<Page>,
};
const names = Object.keys(PAGES).map((name) => [name]);

/** Opens the page of the thing that has this id. */
async function open(name: string, id: string): Promise<Record<string, any>> {
	const { load } = await PAGES[name]();
	const url = new URL('http://localhost:5173/');
	return (await load({ params: { id, key: id }, locals: { user: admin }, url, depends: () => {} } as never)) as Record<string, any>;
}
/** What it answers when it does not open: a status, or the failure itself, which is a 500 for SvelteKit. */
const refusal = (name: string, id: string) =>
	open(name, id).then(
		() => 'opened',
		(thrown) => (isHttpError(thrown) ? thrown.status : thrown)
	);

beforeAll(async () => {
	await Promise.all(Object.values(PAGES).map((page) => page()));
});
beforeEach(async () => {
	down.value = false;
	await setupTestDatabase();
});
afterAll(async () => {
	down.value = false;
	await closeTestDatabase();
});

describe('a page that does not open', () => {
	it.each(names)('%s that is gone does not exist', async (name) => {
		expect(await refusal(name, UNKNOWN)).toBe(404);
	});

	it.each(names)('%s whose link was cut does not exist either', async (name) => {
		for (const cut of [UNKNOWN.slice(0, 20), 'x']) expect(await refusal(name, cut)).toBe(404);
	});

	it.each(names)('%s is not said to be missing when the database is out of reach', async (name) => {
		down.value = true;
		expect(await refusal(name, UNKNOWN)).toEqual(new Error('Connection terminated unexpectedly'));
	});
});

describe('a page that opens', () => {
	it('a Talent', async () => {
		const [talent] = await testDb
			.insert(talents)
			.values({ firstName: 'Agathe', lastName: 'Morin', roleEn: 'Chef', roleFr: 'Cheffe', bioEn: 'Bio', bioFr: 'Bio', socialLinks: '{"instagram":"@agathe"}' })
			.returning();
		expect(await open('a Talent', talent.id)).toMatchObject({ talent: { lastName: 'Morin', socialLinks: { instagram: '@agathe' } } });
	});

	it('a Demande, but never one that a robot sent', async () => {
		const ask = { name: 'Alice Martin', email: 'alice@example.com', inquiryType: 'private_event' as const, message: 'Un dîner pour douze.' };
		const [real, robot] = await testDb.insert(contactSubmissions).values([ask, { ...ask, honeypot: 'http://spam.example' }]).returning();
		expect(await open('a Demande', real.id)).toMatchObject({ demande: { message: 'Un dîner pour douze.' }, linkedEvent: null });
		expect(await refusal('a Demande', robot.id)).toBe(404);
	});

	it('a gift card, and an Event in the staff app', async () => {
		const [card] = await testDb
			.insert(giftCards)
			.values({ code: 'GERM-TEST-0012', initialAmount: 5000, balance: 5000, expiresAt: new Date('2099-01-01') })
			.returning();
		expect(await open('a gift card', card.id)).toMatchObject({ card: { id: card.id }, ledger: [] });

		const [event] = await testDb
			.insert(events)
			.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: new Date('2099-06-01T19:00:00Z'), endDate: new Date('2099-06-01T22:00:00Z'), visibility: 'public', timeZone: 'Europe/Paris' })
			.returning();
		expect(JSON.stringify(await open('an Event, in the staff app', event.id))).toContain(event.id);
	});
});

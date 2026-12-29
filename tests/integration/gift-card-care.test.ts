// @vitest-environment node
/**
 * A gift card is money someone paid: its last day counts whole, in Paris.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { giftCards, users } from '../../src/lib/server/db/schema';
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	TEST_DATABASE_URL
} from '../fixtures/database';

const testDb = getTestDatabase();
const brevo = vi.hoisted(() => ({ send: vi.fn() }));
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));

vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
		BREVO_API_KEY: 'test-key',
		SMTP_FROM_EMAIL: 'noreply@example.com',
		SMTP_FROM_NAME: 'Germinal',
		CONTACT_EMAIL: 'contact@example.com'
	},
	isBrevoConfigured: () => true
}));
// No test talks to Brevo.
vi.mock('../../src/lib/server/services/brevo', () => ({ sendBrevoEmail: brevo.send }));
vi.mock('../../src/lib/server/logger', () => ({
	logger: { ...log, child: () => log },
	emailLogger: log
}));

let svc: typeof import('../../src/lib/server/services/gift-cards');
const ACTOR = crypto.randomUUID();
let actorSeeded = false;

beforeEach(async () => {
	svc = await import('../../src/lib/server/services/gift-cards');
	await setupTestDatabase();
	brevo.send.mockReset().mockResolvedValue('message-id');
	for (const spy of Object.values(log)) spy.mockClear();
	if (!actorSeeded) {
		await testDb.insert(users).values({
			id: ACTOR,
			email: `actor-${crypto.randomUUID()}@example.com`,
			firstName: 'Admin',
			lastName: 'Test',
			passwordHash: 'x',
			role: 'admin'
		});
		actorSeeded = true;
	}
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
	await closeTestDatabase();
});

/** « Now » is this instant for the code under test; timers still run. */
const at = (instant: string) => vi.useFakeTimers({ toFake: ['Date'], now: new Date(instant) });

const card = (over: Record<string, unknown> = {}) =>
	svc.issueGiftCard({ amount: 3500, recipientFirstName: 'Camille', recipientEmail: 'camille@example.com', ...over });
describe('the last day counts whole, in Paris', () => {
	// The two changes of hour (28 March 2027, 31 October 2027), and a summer evening.
	it.each([
		['2027-03-28', '2027-03-28T21:59:00Z', '2027-03-28T22:00:00Z'],
		['2027-10-31', '2027-10-31T22:59:00Z', '2027-10-31T23:00:00Z'],
		['2027-06-01', '2027-06-01T21:00:00Z', '2027-06-01T22:00:00Z']
	])('pays on %s until midnight', async (day, lastEvening, after) => {
		const held = await card({ expiresAt: new Date(`${day}T12:00:00`) });
		at(lastEvening);
		expect((await svc.findUsableGiftCard(held.code)).ok).toBe(true);
		expect((await svc.redeemGiftCard(held.code, { amount: 100, reason: 'door' })).ok).toBe(true);
		expect((await svc.listGiftCards({ status: 'active' })).map((c) => c.id)).toEqual([held.id]);
		expect(await svc.listGiftCards({ status: 'expired' })).toEqual([]);

		at(after);
		expect(await svc.findUsableGiftCard(held.code)).toEqual({ ok: false, reason: 'expired' });
		expect(await svc.redeemGiftCard(held.code, { amount: 100, reason: 'door' })).toEqual({ ok: false, error: 'Carte expirée.' });
		expect(await svc.listGiftCards({ status: 'active' })).toEqual([]);
		expect((await svc.listGiftCards({ status: 'expired' })).map((c) => c.id)).toEqual([held.id]);
	});
});

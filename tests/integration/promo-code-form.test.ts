// @vitest-environment node
/**
 * What the « Créer un code promotionnel » form saves: the reduction to the cent, and the
 * expiry at the hour typed on the Event's clock, whatever the clock of the server.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { events } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

const { actions } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
const { getPromoCodesForEvent } = await import('../../src/lib/server/services/promo-codes');

/** The clock of the production server. */
const clock = process.env.TZ;
process.env.TZ = 'UTC';

afterAll(async () => {
	process.env.TZ = clock;
	await closeTestDatabase();
});

beforeEach(async () => {
	await setupTestDatabase();
});

async function anEvent(timeZone: string) {
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Harvest', titleFr: 'Moisson', slug: `harvest-${Date.now()}`, timeZone, currency: 'EUR' } as typeof events.$inferInsert)
		.returning();
	return event.id;
}

/** Sends the form, then gives back its answer and the codes of the Event. */
async function create(eventId: string, typed: Record<string, string>) {
	const body = new FormData();
	for (const [name, value] of Object.entries({ name: 'Audit', code: 'audit12', discountType: 'amount', discountValue: '12,50', ...typed })) {
		body.set(name, value);
	}
	const answer = (await actions.createPromoCode({
		request: new Request('http://localhost/', { method: 'POST', body }),
		params: { id: eventId },
		locals: { user: { id: 'admin', role: 'admin' }, isAdminDomain: true },
	} as never)) as { success?: string; status?: number; data?: { error: string; field?: string } };
	return { answer, codes: await getPromoCodesForEvent(eventId) };
}

describe('the expiry of a promo code, with the server in UTC', () => {
	it.each([
		['Europe/Paris', '2027-01-15T23:59', '2027-01-15T22:59:00.000Z'],
		['Europe/Paris', '2027-07-15T23:59', '2027-07-15T21:59:00.000Z'],
		['Europe/London', '2027-01-15T23:59', '2027-01-15T23:59:00.000Z'],
		['Europe/London', '2027-07-15T23:59', '2027-07-15T22:59:00.000Z'],
	])('is the hour typed on the clock of an Event in %s (%s)', async (timeZone, typed, instant) => {
		const { codes } = await create(await anEvent(timeZone), { expiresAt: typed });
		expect(codes.map((code) => code.expiresAt)).toEqual([instant]);
	});

	it('refuses what is no date', async () => {
		const { answer, codes } = await create(await anEvent('Europe/Paris'), { expiresAt: '2027-02-30T10:00' });
		expect(answer.data?.error).toBe('Date d’expiration invalide.');
		expect(codes).toEqual([]);
	});
});

describe('the reduction of a promo code', () => {
	const plain = (text: string | undefined) => text?.replace(/\s/g, ' ');

	it('takes off the amount typed, cents included, and names it', async () => {
		const { answer, codes } = await create(await anEvent('Europe/Paris'), {});
		expect(codes[0].coupon).toMatchObject({ discountType: 'amount', discountValue: 1250, currency: 'EUR' });
		expect(plain(answer.success)).toBe('Code AUDIT12 créé : −12,50 €.');
	});

	it('may be under one euro', async () => {
		const { codes } = await create(await anEvent('Europe/Paris'), { discountValue: '0.50' });
		expect(codes[0].coupon.discountValue).toBe(50);
	});

	it('names a percentage', async () => {
		const { answer, codes } = await create(await anEvent('Europe/Paris'), { discountType: 'percent', discountValue: '20' });
		expect(codes[0].coupon).toMatchObject({ discountType: 'percent', discountValue: 20 });
		expect(plain(answer.success)).toBe('Code AUDIT12 créé : −20 %.');
	});

	it.each([
		['amount', '12abc', 'Écrivez un montant, par exemple 72,50.'],
		['amount', '12,505', 'Écrivez un montant, par exemple 72,50.'],
		['amount', '0', 'Le montant doit être supérieur à zéro.'],
		['percent', '12,5', 'Écrivez un pourcentage entier, par exemple 15.'],
		['percent', '12.5', 'Écrivez un pourcentage entier, par exemple 15.'],
		['percent', '101', 'Le pourcentage va de 1 à 100.'],
	])('refuses a %s of « %s » under its field, and saves nothing', async (discountType, discountValue, error) => {
		const { answer, codes } = await create(await anEvent('Europe/Paris'), { discountType, discountValue });
		expect(answer).toMatchObject({ status: 400, data: { error, field: 'discountValue' } });
		expect(codes).toEqual([]);
	});

	it('names the field of a code already taken, or with what it may not hold', async () => {
		const eventId = await anEvent('Europe/Paris');
		await create(eventId, {});
		expect((await create(eventId, {})).answer).toMatchObject({ status: 400, data: { field: 'code' } });
		expect((await create(eventId, { code: 'NOËL 10' })).answer).toMatchObject({ status: 400, data: { field: 'code' } });
	});
});

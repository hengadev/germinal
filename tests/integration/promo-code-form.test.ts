// @vitest-environment node
/**
 * What the « Créer un code promotionnel » form saves: the reduction to the cent, and the
 * expiry at the hour typed on the Event's clock, whatever the clock of the server.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { auditLog, events, promotionCodes, users } from '../../src/lib/server/db/schema';
import { getTestDatabase, setupTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

/** Stripe is never called: whether it is on, and what it answers. */
const stripe = vi.hoisted(() => ({
	on: false,
	createStripeCoupon: vi.fn(async () => ({ id: 'coupon_1' })),
	createStripePromotionCode: vi.fn(async () => ({ id: 'promo_1' })),
	deactivateStripePromotionCode: vi.fn(async () => {}),
	reactivateStripePromotionCode: vi.fn(async (_id: string) => {}),
}));
vi.mock('../../src/lib/server/services/stripe', () => stripe);

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => stripe.on,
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
const { readJournal } = await import('../../src/lib/server/services/journal');
const { sentenceText } = await import('../../src/lib/utils/journal');

/** The clock of the production server. */
const clock = process.env.TZ;
process.env.TZ = 'UTC';

afterAll(async () => {
	process.env.TZ = clock;
	await closeTestDatabase();
});

beforeEach(async () => {
	await setupTestDatabase();
	stripe.on = false;
	vi.clearAllMocks();
});

async function anEvent(timeZone: string) {
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Harvest', titleFr: 'Moisson', slug: `harvest-${Date.now()}`, timeZone, currency: 'EUR' } as typeof events.$inferInsert)
		.returning();
	return event.id;
}

type Answer = { success?: string; status?: number; data?: { error: string; field?: string; another?: boolean } };

/** Presses « Désactiver » or « Réactiver ». */
const press = (action: 'deactivatePromoCode' | 'reactivatePromoCode', promoCodeId: string, as = 'admin') => {
	const body = new FormData();
	body.set('promoCodeId', promoCodeId);
	return actions[action]({
		request: new Request('http://localhost/', { method: 'POST', body }),
		locals: { user: { id: as, role: 'admin' }, isAdminDomain: true },
	} as never) as Promise<Answer>;
};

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

describe('what the Journal keeps of a promo code', () => {
	let admin: string;

	beforeEach(async () => {
		await testDb.delete(auditLog);
		await testDb.delete(users).where(eq(users.email, 'promo-journal@example.com'));
		const [user] = await testDb
			.insert(users)
			.values({ email: 'promo-journal@example.com', passwordHash: '!', firstName: 'Ada', lastName: 'Martin', role: 'admin' })
			.returning();
		admin = user.id;
	});

	/** What the Journal keeps, oldest first. */
	const kept = async () =>
		testDb.select().from(auditLog).orderBy(asc(auditLog.createdAt));
	/** What its page says, oldest first, with no-break spaces written as spaces. */
	const said = async () =>
		(await readJournal({ par: '', type: '' })).entries.map((entry) => sentenceText(entry.sentence).replace(/\s/g, ' ')).reverse();

	const send = (action: 'createPromoCode' | 'deactivatePromoCode' | 'reactivatePromoCode', eventId: string, typed: Record<string, string>, as = admin) => {
		const body = new FormData();
		for (const [name, value] of Object.entries(typed)) body.set(name, value);
		return actions[action]({
			request: new Request('http://localhost/', { method: 'POST', body }),
			params: { id: eventId },
			locals: { user: { id: as, role: 'admin' }, isAdminDomain: true },
		} as never) as Promise<{ success?: string; status?: number }>;
	};
	const amountOff = { name: 'Pour Nina', code: 'noel10', discountType: 'amount', discountValue: '15' };

	it('keeps it created with what it takes off, then switched off, once', async () => {
		const eventId = await anEvent('Europe/Paris');
		await send('createPromoCode', eventId, amountOff);
		await send('createPromoCode', eventId, { ...amountOff, code: 'dix', discountType: 'percent', discountValue: '10' });
		const [amount] = await testDb.select().from(promotionCodes).where(eq(promotionCodes.code, 'NOEL10'));
		await send('deactivatePromoCode', eventId, { promoCodeId: amount.id });
		await send('deactivatePromoCode', eventId, { promoCodeId: amount.id });

		expect(await said()).toEqual([
			'Code promo NOEL10 créé (−15,00 €) · Moisson',
			'Code promo DIX créé (−10 %) · Moisson',
			'Code promo NOEL10 désactivé · Moisson',
		]);
		const [created] = await kept();
		expect(created).toMatchObject({
			adminId: admin,
			action: 'promo_code.create',
			entityType: 'promo_code',
			entityId: amount.id,
			metadata: { code: 'NOEL10', eventId, discountType: 'amount', discountValue: 1500, currency: 'EUR' },
		});
		// The name of a code is typed freely: it is not copied.
		expect(JSON.stringify(created.metadata)).not.toContain('Nina');
	});

	it('keeps it switched on again, once, and only when it was off', async () => {
		const eventId = await anEvent('Europe/Paris');
		await send('createPromoCode', eventId, amountOff);
		const [{ id }] = await getPromoCodesForEvent(eventId);
		await send('reactivatePromoCode', eventId, { promoCodeId: id });
		await send('deactivatePromoCode', eventId, { promoCodeId: id });
		await send('reactivatePromoCode', eventId, { promoCodeId: id });
		await send('reactivatePromoCode', eventId, { promoCodeId: id });

		expect(await said()).toEqual([
			'Code promo NOEL10 créé (−15,00 €) · Moisson',
			'Code promo NOEL10 désactivé · Moisson',
			'Code promo NOEL10 réactivé · Moisson',
		]);
		expect((await kept())[2]).toMatchObject({ action: 'promo_code.reactivate', entityId: id, metadata: { code: 'NOEL10', eventId } });
		expect((await readJournal({ par: '', type: 'evenements' })).entries).toHaveLength(3);
	});

	it('writes nothing for a code that was refused', async () => {
		const eventId = await anEvent('Europe/Paris');
		await send('createPromoCode', eventId, amountOff);
		expect(await send('createPromoCode', eventId, amountOff)).toMatchObject({ status: 400 });

		expect(await kept()).toHaveLength(1);
	});

	it('is created and switched off when the Journal refuses the line', async () => {
		const eventId = await anEvent('Europe/Paris');
		// No such account: the database refuses the line.
		const nobody = crypto.randomUUID();
		expect((await send('createPromoCode', eventId, amountOff, nobody)).success).toContain('NOEL10');
		const [code] = await getPromoCodesForEvent(eventId);
		expect((await send('deactivatePromoCode', eventId, { promoCodeId: code.id }, nobody)).success).toBe('Code promo désactivé');

		expect((await getPromoCodesForEvent(eventId))[0].active).toBe(false);
		expect(await kept()).toEqual([]);
	});
});

describe('a promo code switched off and brought back', () => {
	/** A code of an Event of Paris, created through the form. */
	async function aCode(typed: Record<string, string> = {}) {
		const eventId = await anEvent('Europe/Paris');
		await create(eventId, typed);
		const [code] = await getPromoCodesForEvent(eventId);
		return { eventId, id: code.id, read: async () => (await getPromoCodesForEvent(eventId))[0] };
	}
	const isOff = async (id: string) => {
		const [code] = await testDb.select().from(promotionCodes).where(eq(promotionCodes.id, id));
		return !code.active;
	};

	it('is on again for a guest', async () => {
		const { id } = await aCode();
		await press('deactivatePromoCode', id);
		expect(await isOff(id)).toBe(true);
		expect((await press('reactivatePromoCode', id)).success).toBe('Code AUDIT12 réactivé');
		expect(await isOff(id)).toBe(false);
	});

	it('stays off once it has ended', async () => {
		const { id } = await aCode({ expiresAt: '2020-01-01T10:00' });
		await press('deactivatePromoCode', id);
		expect(await press('reactivatePromoCode', id)).toMatchObject({
			status: 400,
			data: { error: 'Le code AUDIT12 a expiré : il ne peut pas être réactivé. Créez un autre code.', another: true },
		});
		expect(await isOff(id)).toBe(true);
	});

	it('stays off once it is used up', async () => {
		const { id } = await aCode({ maxRedemptions: '2' });
		await testDb.update(promotionCodes).set({ redemptionCount: 2 }).where(eq(promotionCodes.id, id));
		await press('deactivatePromoCode', id);
		expect(await press('reactivatePromoCode', id)).toMatchObject({
			status: 400,
			data: { error: 'Le code AUDIT12 est épuisé : il ne peut pas être réactivé. Créez un autre code.', another: true },
		});
		expect(await isOff(id)).toBe(true);
	});

	it('cannot be created twice, even switched off', async () => {
		const { eventId, id } = await aCode();
		await press('deactivatePromoCode', id);
		expect((await create(eventId, {})).answer).toMatchObject({ status: 400, data: { error: 'Le code AUDIT12 existe déjà.', field: 'code' } });
		expect((await create(await anEvent('Europe/London'), {})).answer.data?.error).toBe('Le code AUDIT12 existe déjà.');
	});

	it('that does not exist is refused in French', async () => {
		const nothing = crypto.randomUUID();
		for (const action of ['deactivatePromoCode', 'reactivatePromoCode'] as const) {
			expect(await press(action, nothing)).toMatchObject({ status: 400, data: { error: 'Code promo introuvable. Rechargez la page.' } });
		}
	});

	it('is brought back at Stripe too', async () => {
		stripe.on = true;
		const { id } = await aCode();
		await press('deactivatePromoCode', id);
		await press('reactivatePromoCode', id);
		expect(stripe.reactivateStripePromotionCode).toHaveBeenCalledExactlyOnceWith('promo_1');
		expect(await isOff(id)).toBe(false);
	});

	it.each([
		['StripeInvalidRequestError', 'Stripe refuse de réactiver le code AUDIT12 : il reste désactivé. Créez un autre code.', true],
		['StripeConnectionError', 'Stripe ne répond pas : le code AUDIT12 reste désactivé. Réessayez.', false],
	])('stays off when Stripe answers with a %s', async (type, error, another) => {
		stripe.on = true;
		const { id } = await aCode();
		await press('deactivatePromoCode', id);
		stripe.reactivateStripePromotionCode.mockRejectedValueOnce(Object.assign(new Error('Coupon is no longer valid'), { type }));
		expect(await press('reactivatePromoCode', id)).toMatchObject({ status: 400, data: { error, another } });
		expect(await isOff(id)).toBe(true);
	});

	it('is not said to be back when the database fails after Stripe', async () => {
		stripe.on = true;
		const { id } = await aCode();
		await press('deactivatePromoCode', id);
		const down = vi.spyOn(testDb, 'transaction').mockRejectedValueOnce(new Error('down'));
		expect(await press('reactivatePromoCode', id)).toMatchObject({ status: 500, data: { error: 'Le code n’a pas pu être réactivé. Réessayez.' } });
		down.mockRestore();
		expect(await isOff(id)).toBe(true);
	});
});

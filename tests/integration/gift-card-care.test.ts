// @vitest-environment node
/**
 * A gift card is money someone paid: it is never issued or moved to a day already past, its last
 * day counts whole in Paris, and cancelling names what is lost.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { auditLog, emailQueue, giftCards, users } from '../../src/lib/server/db/schema';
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
let rules: typeof import('../../src/lib/utils/gift-card');
const ACTOR = crypto.randomUUID();
let actorSeeded = false;

beforeEach(async () => {
	svc = await import('../../src/lib/server/services/gift-cards');
	rules = await import('../../src/lib/utils/gift-card');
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

const stored = async (id: string) => (await testDb.select().from(giftCards).where(eq(giftCards.id, id)))[0];
const journal = (id: string) => testDb.select().from(auditLog).where(eq(auditLog.entityId, id));
const emails = () => testDb.select().from(emailQueue);
const card = (over: Record<string, unknown> = {}) =>
	svc.issueGiftCard({ amount: 3500, recipientFirstName: 'Camille', recipientEmail: 'camille@example.com', ...over });
const byHand = (expiryDay: string) =>
	svc.issueGiftCardByHand(
		{ amount: 3500, expiryDay, recipientFirstName: 'Camille', recipientLastName: '', recipientEmail: 'camille@example.com', message: '' },
		ACTOR
	);

describe('a day to come', () => {
	it('issues for tomorrow, and refuses yesterday, today and a day that does not exist, without a card or an email', async () => {
		at('2028-05-31T21:30:00Z'); // 31 May, 23:30 in Paris
		for (const day of ['2028-05-30', '2028-05-31', '2028-06-31', '2028-13-01', 'demain']) {
			expect(await byHand(day), day).toEqual({ ok: false, error: 'Choisissez une date à venir.', field: 'expiresAt' });
		}
		expect(await testDb.select().from(giftCards)).toHaveLength(0);
		expect(await emails()).toHaveLength(0);

		const issued = await byHand('2028-06-01');
		expect(issued.ok).toBe(true);
		if (!issued.ok) return;
		const lines = await journal(issued.card.id);
		expect(lines.map((line) => [line.action, line.adminId])).toEqual([['gift_card.issue', ACTOR]]);
		expect(JSON.stringify(lines)).not.toContain('camille');
		expect(JSON.stringify(lines)).not.toContain(issued.card.code);
	});

	it('refuses to move a card to today or the past, and leaves it as it was', async () => {
		const held = await card();
		at('2028-05-31T22:30:00Z'); // 1 June, 00:30 in Paris
		for (const day of ['2028-05-31', '2028-06-01', '']) {
			expect(await svc.extendGiftCard(held.id, day, ACTOR), day).toMatchObject({ ok: false, field: 'expiresAt' });
		}
		expect((await stored(held.id)).expiresAt).toEqual(held.expiresAt);
		expect(await journal(held.id)).toHaveLength(0);
	});

	it('says whether the card was prolonged or only has a new last day', async () => {
		const held = await card();
		at('2027-01-10T09:00:00Z');
		const words = async (day: string) => {
			const result = await svc.extendGiftCard(held.id, day, ACTOR);
			return result.ok ? result.message.replace(/\u00a0/g, ' ') : result.error;
		};
		expect(await words('2028-06-01')).toBe('Carte prolongée jusqu’au 1er juin 2028.');
		expect(await words('2028-03-15')).toBe('Carte valable jusqu’au 15 mars 2028.');
		expect(await words('2028-03-15')).toBe('Carte valable jusqu’au 15 mars 2028.');
		const lines = await journal(held.id);
		expect(lines.map((line) => (line.metadata as { shortened?: boolean }).shortened ?? false).sort()).toEqual([false, true]);
	});
});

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

describe('cancelling', () => {
	it('names what is lost, and keeps the amount in the Journal', async () => {
		expect(rules.giftCardLossText(3500).replace(/\s/g, ' ')).toBe(
			'Il reste 35,00 € sur cette carte. Ils seront perdus, et l’acheteur ne sera pas remboursé. Personne n’est prévenu. C’est définitif.'
		);
		expect(rules.giftCardLossText(0)).toBe('Personne n’est prévenu. C’est définitif.');

		const held = await card();
		expect((await svc.cancelGiftCard(held.id, ACTOR, 3500)).ok).toBe(true);
		expect((await journal(held.id))[0].metadata).toMatchObject({ balance: 3500 });
		expect(await emails()).toHaveLength(0);
		expect(await svc.extendGiftCard(held.id, '2099-01-01', ACTOR)).toEqual({
			ok: false,
			error: 'Cette carte est annulée : sa date ne change plus.'
		});
	});

	it('refuses when the card has been used since the question, and says the new amount', async () => {
		const held = await card();
		await svc.redeemGiftCard(held.code, { amount: 1500, reason: 'door' });
		const refused = await svc.cancelGiftCard(held.id, ACTOR, 3500);
		expect(!refused.ok && refused.error.replace(/\s/g, ' ')).toBe(
			'Le solde de la carte a changé : il reste désormais 20,00 € dessus. Rien n’a été annulé.'
		);
		expect((await stored(held.id)).status).toBe('active');
		expect(await journal(held.id)).toHaveLength(0);
		// Without the amount that was named, nothing is cancelled either.
		expect((await svc.cancelGiftCard(held.id, ACTOR, Number.NaN)).ok).toBe(false);
	});

	it('says that another Admin has cancelled it meanwhile', async () => {
		const held = await card();
		const both = await Promise.all([
			svc.cancelGiftCard(held.id, ACTOR, 3500),
			svc.cancelGiftCard(held.id, ACTOR, 3500)
		]);
		expect(both.map((r) => (r.ok ? 'done' : r.error)).sort()).toEqual(['Cette carte est déjà annulée.', 'done']);
		expect(await journal(held.id)).toHaveLength(1);
	});

	/** Holds the card's row, as another writer would, while `during` is started. */
	async function whileHeld<T>(id: string, write: (tx: typeof testDb) => Promise<unknown>, during: () => Promise<T>) {
		let waiting!: Promise<T>;
		await testDb.transaction(async (tx) => {
			await tx.select().from(giftCards).where(eq(giftCards.id, id)).for('update');
			waiting = during();
			await new Promise((resolve) => setTimeout(resolve, 100));
			await write(tx as unknown as typeof testDb);
		});
		return waiting;
	}

	it('is not done when a payment gets the card first', async () => {
		const held = await card();
		const result = await whileHeld(
			held.id,
			(tx) => svc.redeemGiftCard(held.code, { amount: 1000, reason: 'door', tx }),
			() => svc.cancelGiftCard(held.id, ACTOR, 3500)
		);
		expect(result.ok).toBe(false);
		expect(await stored(held.id)).toMatchObject({ status: 'active', balance: 2500 });
	});

	it('stops a payment that waits for the card', async () => {
		const held = await card();
		const result = await whileHeld(
			held.id,
			(tx) => tx.update(giftCards).set({ status: 'cancelled' }).where(eq(giftCards.id, held.id)),
			() => svc.redeemGiftCard(held.code, { amount: 1000, reason: 'door' })
		);
		expect(result).toEqual({ ok: false, error: 'Carte annulée.' });
		expect((await stored(held.id)).balance).toBe(3500);
	});

	it('is done before a new date that follows it, which is then refused', async () => {
		const held = await card();
		const both = await Promise.all([
			svc.cancelGiftCard(held.id, ACTOR, 3500),
			svc.extendGiftCard(held.id, '2099-01-01', ACTOR)
		]);
		expect(both[0].ok).toBe(true);
		expect((await stored(held.id)).status).toBe('cancelled');
	});
});

describe('the forms of the page', () => {
	const post = async (name: 'extend' | 'cancel', id: string, fields: Record<string, string>) => {
		const { actions } = await import('../../src/routes/(admin)/admin/cartes-cadeaux/[id]/+page.server');
		return actions[name]({
			locals: { user: { id: ACTOR, role: 'admin' } },
			params: { id },
			request: new Request('http://localhost', { method: 'POST', body: new URLSearchParams(fields) })
		} as never) as Promise<Record<string, unknown>>;
	};

	it('answer what happened, or the refusal with its field', async () => {
		const held = await card();
		expect(await post('extend', held.id, { expiresAt: '2001-01-01' })).toMatchObject({
			status: 400,
			data: { extendError: 'Choisissez une date à venir.', field: 'expiresAt' }
		});
		expect(await post('extend', held.id, { expiresAt: '2099-01-01' })).toMatchObject({ extendSuccess: true });
		expect(await post('cancel', held.id, {})).toMatchObject({ status: 400 });
		expect(await post('cancel', held.id, { balance: '3500' })).toEqual({ cancelSuccess: true });
	});
});

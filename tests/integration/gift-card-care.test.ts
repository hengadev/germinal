// @vitest-environment node
/**
 * A gift card is money someone paid: it is never issued or moved to a day already past, its last
 * day counts whole in Paris, cancelling names what is lost, and its email is sent again to an
 * address kept only once the email has left.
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

	it('is done before an email or a new date that follow it, which then refuse', async () => {
		const held = await card();
		let cancelled!: Promise<unknown>;
		let sent!: ReturnType<typeof svc.resendGiftCardEmail>;
		let extended!: ReturnType<typeof svc.extendGiftCard>;
		const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
		// The row is held, so the cancellation waits while the two others are asked for.
		await testDb.transaction(async (tx) => {
			await tx.select().from(giftCards).where(eq(giftCards.id, held.id)).for('update');
			cancelled = svc.cancelGiftCard(held.id, ACTOR, 3500);
			await pause();
			sent = svc.resendGiftCardEmail(held.id, 'camille@example.com', ACTOR);
			extended = svc.extendGiftCard(held.id, '2099-01-01', ACTOR);
			await pause();
		});
		expect(await cancelled).toMatchObject({ ok: true });
		expect(await sent).toMatchObject({ ok: false });
		expect(await extended).toMatchObject({ ok: false });
		expect(brevo.send).not.toHaveBeenCalled();
	});

	it('waits for an email that is leaving, and a payment does not', async () => {
		const held = await card();
		let leave!: () => void;
		brevo.send.mockImplementation(() => new Promise<string>((resolve) => (leave = () => resolve('id'))));
		const sent = svc.resendGiftCardEmail(held.id, 'autre@example.com', ACTOR);
		await vi.waitFor(() => expect(brevo.send).toHaveBeenCalled());

		let done = false;
		const cancelled = svc.cancelGiftCard(held.id, ACTOR, 2500).finally(() => (done = true));
		expect((await svc.redeemGiftCard(held.code, { amount: 1000, reason: 'door' })).ok).toBe(true);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(done).toBe(false);

		leave();
		expect(await sent).toMatchObject({ ok: true });
		expect(await cancelled).toMatchObject({ ok: true });
		expect(await stored(held.id)).toMatchObject({ status: 'cancelled', balance: 2500, recipientEmail: 'autre@example.com' });
	});
});

describe('sending the card again', () => {
	it('sends the code to the new address, then keeps it on the card, without any address in the Journal', async () => {
		const held = await card({ buyerFirstName: 'Paul', buyerEmail: 'paul@example.com' });
		expect(await svc.resendGiftCardEmail(held.id, ' Camille.New@Example.com ', ACTOR)).toEqual({
			ok: true,
			message: 'Email envoyé à camille.new@example.com.'
		});
		// One email, the card: the buyer gets nothing.
		expect(brevo.send).toHaveBeenCalledTimes(1);
		const [, sent] = brevo.send.mock.calls[0];
		expect(sent.to).toEqual([{ email: 'camille.new@example.com' }]);
		expect(sent.textContent).toContain(rules.formatGiftCardCode(held.code));
		expect(await stored(held.id)).toMatchObject({ recipientEmail: 'camille.new@example.com', buyerEmail: 'paul@example.com' });
		expect((await emails()).map((row) => [row.type, row.status])).toEqual([['gift_card', 'sent']]);

		const [line] = await journal(held.id);
		expect(line).toMatchObject({ action: 'gift_card.resend', adminId: ACTOR });
		expect(line.metadata).toMatchObject({ to: 'recipient', addressChanged: true });
		expect(JSON.stringify(line)).not.toMatch(/@|example/);
		expect(JSON.stringify(line)).not.toContain(held.code);
		expect(JSON.stringify(Object.values(log).map((spy) => spy.mock.calls))).not.toContain(rules.formatGiftCardCode(held.code));
	});

	it('says what is left on a card that has been used', async () => {
		const held = await card();
		const text = async () => {
			await svc.resendGiftCardEmail(held.id, 'camille@example.com', ACTOR);
			const [, sent] = brevo.send.mock.calls.at(-1)!;
			return `${sent.textContent} ${sent.htmlContent}`.replace(/\s/g, ' ');
		};
		expect(await text()).not.toMatch(/reste|utilisée/);
		await svc.redeemGiftCard(held.code, { amount: 1500, reason: 'door' });
		expect((await text()).match(/35,00 €(<\/strong>)?\. Il vous reste 20,00 € à utiliser\./g)).toHaveLength(2);
		await svc.redeemGiftCard(held.code, { amount: 2000, reason: 'door' });
		expect((await text()).match(/Elle a déjà été utilisée en entier\./g)).toHaveLength(2);
	});

	it('goes to the buyer when the card was sent to them, and keeps a correction as theirs', async () => {
		const held = await card({ recipientEmail: null, buyerFirstName: 'Paul', buyerEmail: 'paul@example.com' });
		expect((await svc.resendGiftCardEmail(held.id, 'paul.b@example.com', ACTOR)).ok).toBe(true);
		expect(brevo.send.mock.calls[0][1].textContent).toContain('Bonjour Paul,');
		expect(await stored(held.id)).toMatchObject({ recipientEmail: null, buyerEmail: 'paul.b@example.com' });
		expect((await journal(held.id))[0].metadata).toMatchObject({ to: 'buyer' });
	});

	it('corrects both addresses of a card issued by hand, which has one person', async () => {
		const held = await card({ buyerEmail: 'camille@example.com', origin: 'admin' });
		await svc.resendGiftCardEmail(held.id, 'juste@example.com', ACTOR);
		expect(await stored(held.id)).toMatchObject({ recipientEmail: 'juste@example.com', buyerEmail: 'juste@example.com' });
	});

	it('keeps the old address and writes nothing in the Journal when the email does not leave', async () => {
		const held = await card();
		brevo.send.mockRejectedValue(Object.assign(new Error('Brevo answered 401: unauthorized'), { status: 401 }));
		expect(await svc.resendGiftCardEmail(held.id, 'autre@example.com', ACTOR)).toEqual({
			ok: false,
			error: 'L’email n’est pas parti.'
		});
		expect((await stored(held.id)).recipientEmail).toBe('camille@example.com');
		expect(await journal(held.id)).toHaveLength(0);
		// Kept as failed, never as waiting: it must not leave later.
		expect((await emails()).map((row) => row.status)).toEqual(['failed']);
		expect(log.error).toHaveBeenCalled();
		expect(JSON.stringify(log.error.mock.calls)).not.toContain(held.code);

		// Without an answer, nobody knows.
		brevo.send.mockRejectedValue(new Error('Brevo unreachable: The operation was aborted due to timeout'));
		expect(await svc.resendGiftCardEmail(held.id, 'autre@example.com', ACTOR)).toEqual({
			ok: false,
			error: 'Le service d’envoi n’a pas répondu : l’email est peut-être parti.'
		});
	});

	it('refuses a bad address, a cancelled card and an expired one, saying why', async () => {
		const held = await card({ expiresAt: new Date('2027-03-03T12:00:00') });
		at('2027-03-03T20:00:00Z');
		expect(await svc.resendGiftCardEmail(held.id, 'camille', ACTOR)).toEqual({
			ok: false,
			error: 'Saisissez une adresse email valide.',
			field: 'email'
		});
		// Its last day: still sent.
		expect((await svc.resendGiftCardEmail(held.id, 'camille@example.com', ACTOR)).ok).toBe(true);

		at('2027-03-04T08:00:00Z');
		const expired = await svc.resendGiftCardEmail(held.id, 'camille@example.com', ACTOR);
		expect(!expired.ok && expired.error.replace(/\s/g, ' ')).toBe(
			'Cette carte a expiré, elle était valable jusqu’au 3 mars 2027 : son email ne part plus. Prolongez-la d’abord.'
		);
		await svc.cancelGiftCard(held.id, ACTOR, 3500);
		expect(await svc.resendGiftCardEmail(held.id, 'camille@example.com', ACTOR)).toEqual({
			ok: false,
			error: 'Cette carte est annulée : son email ne part plus.'
		});
		expect(brevo.send).toHaveBeenCalledTimes(1);
	});
});

describe('the forms of the page', () => {
	const post = async (name: 'extend' | 'cancel' | 'resend', id: string, fields: Record<string, string>) => {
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
		expect(await post('resend', held.id, { email: '' })).toMatchObject({
			status: 400,
			data: { resendError: 'Saisissez une adresse email valide.', field: 'email' }
		});
		expect(await post('resend', held.id, { email: 'camille@example.com' })).toEqual({
			resendSuccess: true,
			message: 'Email envoyé à camille@example.com.'
		});
		expect(await post('cancel', held.id, {})).toMatchObject({ status: 400 });
		expect(await post('cancel', held.id, { balance: '3500' })).toEqual({ cancelSuccess: true });
	});
});

// @vitest-environment node
/**
 * The page of a Reservation, from À traiter: what is owed is there with its
 * reason, it is given back once, and the Reservation stays as it is. And a
 * Balance marked as settled by mistake is put back, whenever it is found.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import {
	auditLog,
	eventSessions,
	events,
	giftCardLedger,
	giftCards,
	payments,
	reservationStatusEnum,
	reservations,
	users,
} from '../../src/lib/server/db/schema';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';
import { payDepositBy, type Means } from '../fixtures/deposits';
import { balanceToCollect } from '../../src/lib/utils/balance-due';

const testDb = getTestDatabase();

/** Stripe: the same key gets the same answer, and the money leaves once for each key. */
const bank = vi.hoisted(() => ({
	answers: new Map<string, { id: string; amount: number } | Error>(),
	refusal: null as Error | null,
	/** The money leaves, but the answer never comes back to the app. */
	losesAnswers: false,
	/** It answers once this many requests have come: they are really there at the same moment. */
	waitsFor: 1,
	asked: 0,
	/** What it says that it gave back, when asked: what left, unless a test says otherwise. */
	gave: undefined as number | Error | undefined,
}));
/** What really left, in cents. */
const left = () => [...bank.answers.values()].reduce((sum, answer) => sum + (answer instanceof Error ? 0 : answer.amount), 0);
const stripeError = (type: string, message: string, code?: string) => Object.assign(new Error(message), { type, code });
const noAnswer = () => stripeError('StripeConnectionError', 'An error occurred with our connection to Stripe.');

vi.mock('../../src/lib/server/services/stripe', () => ({
	createCheckoutSession: vi.fn(),
	cancelCheckoutSession: vi.fn(),
	createRefund: vi.fn(async (_id: string, amount: number, { idempotencyKey }: { idempotencyKey: string }) => {
		bank.asked += 1;
		while (bank.asked < bank.waitsFor) await new Promise((soon) => setTimeout(soon, 5));
		const answer = bank.answers.get(idempotencyKey) ?? bank.refusal ?? { id: `re_${bank.answers.size}`, amount };
		bank.answers.set(idempotencyKey, answer);
		if (answer instanceof Error) throw answer;
		if (bank.losesAnswers) throw noAnswer();
		return answer;
	}),
	refundedByStripe: vi.fn(async () => {
		if (bank.gave instanceof Error) throw bank.gave;
		return bank.gave ?? left();
	}),
}));

const notifications = vi.hoisted(() => ({
	sendRefundEmail: vi.fn(),
	sendCancellationEmail: vi.fn(),
	sendReservationModifiedEmail: vi.fn(),
	sendRefundSMS: vi.fn(),
	sendCancellationSMS: vi.fn(),
}));
vi.mock('../../src/lib/server/services/email', () => notifications);
vi.mock('../../src/lib/server/services/sms', () => notifications);
vi.mock('../../src/lib/server/services/waitlist', () => ({ notifyWaitlist: vi.fn() }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, STRIPE_SECRET_KEY: 'sk_test_fake' },
	isStripeEnabled: () => true,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));

const page = () => import('../../src/routes/(admin)/admin/reservations/[id]/+page.server');
const plain = (text: unknown) => String(text).replace(/\s/g, ' ');

beforeEach(async () => {
	await setupTestDatabase();
	vi.clearAllMocks();
	bank.answers.clear();
	Object.assign(bank, { refusal: null, losesAnswers: false, waitsFor: 1, asked: 0, gave: undefined });
});
afterAll(closeTestDatabase);

const HOUR = 3_600_000;
const DISPUTED = 'Refund failed: {"target":4320,"code":"charge_disputed","message":"Charge has been charged back."}';

async function admin(firstName = 'Camille') {
	const [user] = await testDb
		.insert(users)
		.values({ email: `${crypto.randomUUID()}@example.com`, firstName, lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
		.returning();
	return user;
}

/** Four Guests, 100.00 paid online and 40.00 due on site. By default a refund of 43.20 was refused. */
async function booking(
	options: {
		status?: (typeof reservationStatusEnum.enumValues)[number];
		lastError?: string | null;
		means?: Means;
		seatingIn?: number;
	} = {}
) {
	const startTime = new Date(Date.now() + (options.seatingIn ?? 48) * HOUR);
	const endTime = new Date(startTime.getTime() + 3 * HOUR);
	const [event] = await testDb
		.insert(events)
		.values({ titleEn: 'Dinner', titleFr: 'Dîner', startDate: startTime, endDate: endTime, visibility: 'public', timeZone: 'Europe/Paris' })
		.returning();
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id, serviceId: await seedServiceForSession(testDb, event.id, startTime, endTime),
			startTime, endTime, totalCapacity: 20, availableCapacity: 16, published: true,
		})
		.returning();
	const [{ id }] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seating.id, guestName: 'Elio Conti', guestEmail: 'elio@example.com', quantity: 4, totalAmount: 14000, depositAmount: 10000,
			balanceAmount: 4000, currency: 'EUR', status: options.status ?? 'confirmed', accessToken: crypto.randomUUID(), expiresAt: startTime,
		})
		.returning();
	await testDb.insert(payments).values({
		reservationId: id, stripePaymentIntentId: `pi_${id}`, idempotencyKey: `ik_${id}`, amount: 10000, currency: 'EUR', status: 'succeeded',
		lastError: options.lastError === undefined ? DISPUTED : options.lastError,
	});
	const paid = await payDepositBy(testDb, id, options.means ?? 'bank card');
	if (options.status === 'cancelled') {
		await testDb.insert(auditLog).values({ action: 'reservation.cancel', entityType: 'reservation', entityId: id, metadata: { appliedAmount: 0, missing: 4320 } });
	}

	const camille = await admin();
	const call = async (action: 'refund' | 'settleBalance' | 'undoSettleBalance' | 'cancel' | 'closeRefused', fields: Record<string, string>, user = { id: camille.id, role: 'admin' }) => {
		const answer = (await (await page()).actions[action]({
			request: new Request('http://x/', { method: 'POST', body: new URLSearchParams(fields) }),
			locals: { user }, params: { id },
		} as never)) as { status?: number; message?: string; data?: { error: string; refundable?: number; missing?: number } };
		return { ...answer, said: plain(answer.message ?? answer.data?.error) };
	};
	const load = async () =>
		(await (await page()).load({ params: { id }, locals: { user: { id: camille.id, role: 'admin' } } } as never)) as {
			refundOwed: { kind: string; amount: number; detail: string; upTo: number | null } | null;
			party: { depositPaid: number };
			reservation: { status: string; balanceSettledAt: string | null; balanceSettledByName: string | null; lastSettlement: object; session: { event: object } };
		};
	/** « Rembourser », as the panel sends it: the page is read first, unless a test says what it showed. */
	const refund = async (amount: string, shown: Record<string, string> = {}) => {
		const { party, reservation } = await load();
		return call('refund', { amount, refundableShown: String(party.depositPaid), statusShown: reservation.status, ...shown });
	};
	/** « Marquer … comme réglé », as the button sends it: the amount it names. */
	const settle = async () => call('settleBalance', { amount: String(balanceToCollect((await load()).reservation as never)) });
	const row = async () => (await testDb.select().from(reservations).where(eq(reservations.id, id)))[0];
	const free = async () => (await testDb.select().from(eventSessions).where(eq(eventSessions.id, seating.id)))[0].availableCapacity;
	/** What was written since its cancellation. */
	const journal = async () =>
		(await testDb.select().from(auditLog).where(eq(auditLog.entityId, id)).orderBy(auditLog.createdAt)).filter((line) => line.action !== 'reservation.cancel');
	const alerts = async () => (await (await import('../../src/lib/server/services/money-alerts')).moneyAlerts()).map(({ kind, amount }) => ({ kind, amount }));
	return { id, camille, seating, ...paid, call, load, refund, settle, row, free, journal, alerts };
}

it.each([['fixed', 2500], ['none', 0], ['percent', 100]] as const)('the page of a Reservation is told how its Event is paid: %s %i', async (depositType, depositValue) => {
	const b = await booking({ lastError: null });
	await testDb.update(events).set({ depositType, depositValue });
	expect((await b.load()).reservation.session.event).toMatchObject({ depositType, depositValue });
});

describe('from À traiter, the page of the Reservation', () => {
	it.each([
		['cancelled, with a refused refund', { status: 'cancelled' }, { kind: 'refund_failed', amount: 4320, detail: 'Paiement contesté par le client auprès de sa banque' }],
		['paid, but expired', { status: 'expired', lastError: null }, { kind: 'paid_without_seat', amount: 10000 }],
		['still confirmed, with a refused refund', { status: 'confirmed' }, { kind: 'refund_failed', amount: 4320 }],
	] as const)('%s: says what is owed, and gives it back', async (_case, options, owed) => {
		const b = await booking(options);
		const before = { row: await b.row(), free: await b.free() };
		expect((await b.load()).refundOwed).toMatchObject(owed);

		expect((await b.refund(String(owed.amount / 100))).said).toMatch(/remboursés/);
		expect(left()).toBe(owed.amount);
		// The page at once, and À traiter.
		expect(await b.load()).toMatchObject({ refundOwed: null, party: { depositPaid: 10000 - owed.amount } });
		expect(await b.alerts()).toEqual([]);
		// Same seats, same Balance, same Ticket.
		expect({ row: await b.row(), free: await b.free() }).toEqual(before);
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: owed.amount, reservationState: options.status === 'confirmed' ? 'valid' : undefined });
		expect(notifications.sendCancellationEmail).not.toHaveBeenCalled();
		expect(await b.journal()).toMatchObject([{ action: 'reservation.refund', adminId: b.camille.id, metadata: { amount: owed.amount } }]);
	});

	it('a smaller amount leaves the rest owed, for the same reason', async () => {
		const b = await booking();
		await b.refund('20');
		expect((await b.load()).refundOwed).toMatchObject({ amount: 2320, detail: 'Paiement contesté par le client auprès de sa banque' });
	});

	it.each([
		['above what can be given back', { amount: '100,01' }, 'Le maximum est de 100,00 €.'],
		['left empty', { amount: '' }, 'Indiquez le montant à rembourser.'],
		['that is no amount', { amount: 'dix' }, 'Écrivez un montant, par exemple 72,50.'],
		['from a page that does not say what it showed', { amount: '10', refundableShown: '' }, 'Cette page n’est plus à jour. Rechargez-la avant de rembourser.'],
		['from a page where it was not cancelled yet', { amount: '10', statusShown: 'confirmed' }, 'Cette réservation est déjà annulée.'],
	])('refuses an amount %s', async (_what, { amount, ...shown }, error) => {
		const b = await booking({ status: 'cancelled' });
		expect(await b.refund(amount, shown)).toMatchObject({ status: expect.any(Number), said: error });
		expect(left()).toBe(0);
	});

	it('refuses to empty a Reservation that got its seats while its page said that it had expired', async () => {
		const b = await booking({ lastError: null });
		expect((await b.refund('100', { statusShown: 'expired' })).said).toBe(
			'Cette réservation a été confirmée entre-temps : vérifiez avant de rembourser.'
		);
		expect(left()).toBe(0);
	});

	it('is for the Admins only', async () => {
		const b = await booking();
		for (const action of ['refund', 'undoSettleBalance'] as const) {
			await expect(b.call(action, { amount: '10' }, { id: b.camille.id, role: 'staff' })).rejects.toMatchObject({ status: 403 });
		}
	});
});

describe.each(['confirmed', 'cancelled', 'expired'] as const)('the money of a %s Reservation leaves once', (status) => {
	const SHOWN = { refundableShown: '10000', statusShown: status };
	const send = (b: Awaited<ReturnType<typeof booking>>, amount = '43,20') => b.call('refund', { amount, ...SHOWN });
	/** Whoever has no seat is owed the rest of what they paid too. */
	const after = status === 'expired' ? [{ kind: 'paid_without_seat', amount: 5680 }] : [];

	it('pressed twice, or by two Admins at the same moment', async () => {
		const b = await booking({ status });
		bank.gave = 0;
		bank.waitsFor = 2;
		const answers = await Promise.all([send(b), send(b)]);
		expect(answers.map(({ said }) => said)).toEqual(Array(2).fill(expect.stringMatching(/^43,20 € remboursés\./)));
		expect((await send(b)).said).toMatch(/^Ce remboursement de 43,20 € était déjà fait\./);
		expect(left()).toBe(4320);
		expect(await b.refunded()).toBe(4320);
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(await b.journal()).toHaveLength(1);
	});

	it('when two Admins send another amount at the same moment', async () => {
		const b = await booking({ status });
		bank.gave = 0;
		// Stripe answers the first one once the second has been refused.
		let answer = () => {};
		const { createRefund } = await import('../../src/lib/server/services/stripe');
		vi.mocked(createRefund).mockImplementationOnce(async (_id, amount) => {
			await new Promise<void>((done) => (answer = done));
			bank.answers.set('first', { id: 're_first', amount: amount! });
			return { id: 're_first', amount } as never;
		});
		const first = send(b);
		await vi.waitFor(() => expect(createRefund).toHaveBeenCalledOnce());
		expect(await send(b, '40')).toMatchObject({
			status: 422,
			said: 'Stripe n’a pas encore répondu pour 43,20 €. Redemandez d’abord 43,20 € : ils ne partiront pas deux fois.',
		});
		answer();
		await first;
		expect(left()).toBe(4320);
	});

	it('when Stripe did not answer, and the same amount is asked for again', async () => {
		const b = await booking({ status });
		bank.losesAnswers = true;
		bank.gave = noAnswer();
		expect((await send(b)).said).toBe('Stripe n’a pas répondu. Réessayez avec le même montant : il ne partira pas deux fois.');
		expect(await b.alerts()).toEqual([{ kind: 'refund_failed', amount: 4320 }]);
		bank.losesAnswers = false;
		expect((await send(b)).said).toMatch(/^43,20 € remboursés\./);
		expect(left()).toBe(4320);
		expect(await b.alerts()).toEqual(after);
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
	});

	it('when Stripe did not answer, and has forgotten the request since', async () => {
		const b = await booking({ status });
		bank.losesAnswers = true;
		bank.gave = noAnswer();
		await send(b);
		bank.losesAnswers = false;
		bank.gave = left();
		bank.answers.clear();
		expect((await send(b)).said).toBe('Stripe avait déjà rendu 43,20 € : c’est noté.');
		expect(left()).toBe(0);
		expect(await b.refunded()).toBe(4320);
		expect(await b.alerts()).toEqual(after);
		// Nobody had told them.
		expect(notifications.sendRefundEmail).toHaveBeenCalledOnce();
		expect(notifications.sendRefundEmail.mock.calls[0][0]).toMatchObject({ amount: 4320 });
	});
});

describe('when Stripe says that the payment is refunded already', () => {
	const already = () => {
		bank.refusal = stripeError('StripeInvalidRequestError', 'Charge ch_1 has already been refunded.', 'charge_already_refunded');
	};

	it.each(['cancelled', 'confirmed'] as const)('writes down what it gave back, and the Guest of a %s Reservation is not written to', async (status) => {
		const b = await booking({ status });
		already();
		bank.gave = 10000;
		expect((await b.refund('43,20')).said).toBe('Stripe avait déjà rendu 100,00 € : c’est noté.');
		expect(await b.refunded()).toBe(10000);
		expect((await b.load()).refundOwed).toBeNull();
		expect((await b.row()).status).toBe(status);
		for (const send of Object.values(notifications)) expect(send).not.toHaveBeenCalled();
		expect((await b.journal()).at(-1)).toMatchObject({ action: 'reservation.refunded_by_stripe', adminId: b.camille.id, metadata: { amount: 10000 } });
		// A Guest who got everything back and still has their seats is another question.
		expect(await b.alerts()).toEqual(status === 'confirmed' ? [{ kind: 'refunded_but_active', amount: 10000 }] : []);
	});

	it.each([
		['says that nothing was', 0],
		['does not answer', noAnswer()],
	])('changes nothing when it %s', async (_what, gave) => {
		const b = await booking({ status: 'cancelled' });
		already();
		bank.gave = gave;
		expect(await b.refund('43,20')).toMatchObject({ status: 422, said: 'Stripe a refusé le remboursement. Rien n’a été rendu : paiement déjà remboursé.' });
		expect(await b.refunded()).toBe(0);
		expect((await b.load()).refundOwed).toMatchObject({ amount: 4320, detail: 'Paiement déjà remboursé' });
	});
});

describe('with a gift card', () => {
	it('what it takes of an amount that Stripe owed is not owed any more', async () => {
		const b = await booking({ means: 'both' });
		expect((await b.refund('43,20')).said).toBe('43,20 € remboursés. La réservation reste valable.');
		expect([await b.credited(), await b.refunded()]).toEqual([4320, 0]);
		expect(await b.alerts()).toEqual([]);

		// 6.80 more goes to it, the rest through Stripe.
		await b.refund('10');
		expect([await b.credited(), await b.refunded()]).toEqual([5000, 320]);
	});

	it('what it can no longer take goes to À traiter, once', async () => {
		const b = await booking({ status: 'cancelled', means: 'both', lastError: null });
		await b.cancelCard();
		const shown = { refundableShown: '10000', statusShown: 'cancelled' };
		const answer = '50,00 € remboursés. Carte cadeau annulée : 30,00 € à rendre autrement.';
		expect((await b.call('refund', { amount: '80', ...shown })).said).toBe(answer);
		await b.call('refund', { amount: '80', ...shown });
		expect([await b.credited(), await b.refunded()]).toEqual([0, 5000]);
		expect(await b.alerts()).toEqual([{ kind: 'gift_card_lost', amount: 3000 }]);
	});
});

describe('a Reservation kept on purpose', () => {
	it('is still asked about once Stripe’s dashboard gave back the rest of what it paid', async () => {
		const b = await booking({ lastError: null });
		const { changeGuests } = await import('../../src/lib/server/services/party-size');
		const { handleRefund } = await import('../../src/lib/server/services/payments');
		bank.refusal = stripeError('StripeInvalidRequestError', 'Insufficient funds.', 'balance_insufficient');
		// One Guest left at 35.00: 65.00 are over-paid, and refused.
		await changeGuests({ reservationId: b.id, quantity: 1, refundAmount: 6500, actorId: b.camille.id });
		bank.refusal = null;
		expect((await b.load()).refundOwed).toMatchObject({ amount: 6500 });
		await b.refund('65');
		expect(await b.alerts()).toEqual([]);
		await handleRefund({ payment_intent: `pi_${b.id}`, amount: 10000, amount_refunded: 10000 } as never);
		expect(await b.alerts()).toEqual([{ kind: 'refunded_but_active', amount: 10000 }]);
	});
});

describe('« C’est rendu » on a refused refund', () => {
	const ACTIONS = { otherwise: 'reservation.refund_given_otherwise', nothing: 'reservation.refund_dropped' } as const;
	type How = keyof typeof ACTIONS;
	/** The window, as it sends one of its two answers. */
	const press = (b: Awaited<ReturnType<typeof booking>>, how: How, upTo = 4320, user?: { id: string; role: string }) =>
		b.call('closeRefused', { how, upTo: String(upTo) }, user);
	const closings = async (b: Awaited<ReturnType<typeof booking>>) =>
		(await b.journal()).filter((line) => Object.values<string>(ACTIONS).includes(line.action));
	const refuseRefunds = () => (bank.refusal = stripeError('StripeInvalidRequestError', 'Charge ch_1 has been charged back.', 'charge_disputed'));
	const nobodyWasWrittenTo = () => {
		for (const send of Object.values(notifications)) expect(send).not.toHaveBeenCalled();
	};

	describe.each([
		['otherwise', '43,20 € rendus à Elio Conti : c’est noté.', 5680],
		['nothing', 'Plus rien à rendre à Elio Conti pour 43,20 € : c’est noté.', 10000],
	] as const)('answered « %s »', (how, said, stillHeld) => {
		it.each(['confirmed', 'cancelled', 'expired'] as const)('the alert of a %s Reservation goes, and no money moves', async (status) => {
			const b = await booking({ status });
			const before = await b.row();
			expect((await b.load()).refundOwed).toMatchObject({ kind: 'refund_failed', amount: 4320, upTo: 4320 });

			expect((await press(b, how)).said).toBe(said);
			// Whoever has no seat is still owed the rest of what they paid.
			const rest = status === 'expired' ? [{ kind: 'paid_without_seat', amount: 5680 }] : [];
			expect(await b.alerts()).toEqual(rest);
			expect((await b.load()).party.depositPaid).toBe(stillHeld);
			expect(await closings(b)).toMatchObject([
				{ action: ACTIONS[how], adminId: b.camille.id, createdAt: expect.any(Date), metadata: { amount: 4320, currency: 'EUR' } },
			]);
			expect([bank.asked, await b.refunded(), await b.row()]).toEqual([0, 0, before]);
			nobodyWasWrittenTo();
		});

		it('counts once when pressed twice, or by two Admins at once', async () => {
			const b = await booking();
			const other = { id: (await admin('Noé')).id, role: 'admin' };
			const answers = await Promise.all([press(b, how), press(b, how, 4320, other)]);
			expect(answers.map((answer) => answer.said).sort()).toEqual([said, 'C’était déjà noté.'].sort());
			expect((await press(b, how)).said).toBe('C’était déjà noté.');
			expect(await closings(b)).toHaveLength(1);
			expect((await b.load()).party.depositPaid).toBe(stillHeld);
		});

		it('leaves what was refused since the page was opened', async () => {
			const b = await booking();
			refuseRefunds();
			await b.refund('70');
			expect((await press(b, how)).said).toBe(said);
			expect((await b.load()).refundOwed).toMatchObject({ amount: 2680, upTo: 7000 });
			// The same press again closes nothing of the new amount.
			expect((await press(b, how)).said).toBe('C’était déjà noté.');
			expect(await b.alerts()).toEqual([{ kind: 'refund_failed', amount: 2680 }]);
		});

		it('asks again only for what is refused after it', async () => {
			const b = await booking();
			await press(b, how);
			refuseRefunds();
			await b.refund('20');
			expect((await b.load()).refundOwed).toMatchObject({ amount: 2000, upTo: 6320 });
			expect((await press(b, how)).said).toBe('C’était déjà noté.');
			await press(b, how, 6320);
			expect(await b.alerts()).toEqual([]);
			expect((await closings(b)).map((line) => line.metadata)).toMatchObject([{ amount: 4320 }, { amount: 2000 }]);
		});

		it('then a cancellation by Germinal gives back what is still held, and nothing after it', async () => {
			const b = await booking();
			await press(b, how);
			await b.call('cancel', { cancelledBy: 'germinal' });
			expect([left(), await b.refunded()]).toEqual([stillHeld, stillHeld]);
			expect(await b.alerts()).toEqual([]);
			expect((await b.refund('1')).said).toBe('Le maximum est de 0,00 €.');
			expect(left()).toBe(stillHeld);
		});

		it('then a cancellation by the Guest, and a gesture, never give more than is held', async () => {
			const b = await booking();
			await press(b, how);
			await b.call('cancel', { cancelledBy: 'guest', amount: '10' });
			// A gesture on the cancelled Reservation: all that is left, once.
			const rest = stillHeld - 1000;
			expect((await b.refund(String(rest / 100))).said).toMatch(/remboursés\.$/);
			expect([left(), await b.refunded()]).toEqual([stillHeld, stillHeld]);
			expect((await b.refund('1')).said).toBe('Le maximum est de 0,00 €.');
			expect(await b.alerts()).toEqual([]);
		});
	});

	it('two answers at once: the first one counts', async () => {
		const b = await booking();
		const answers = await Promise.all([press(b, 'otherwise'), press(b, 'nothing')]);
		expect(answers.map((answer) => answer.said)).toContain('C’était déjà noté.');
		expect(await closings(b)).toHaveLength(1);
	});

	it('is not there for a request that Stripe left without an answer: that one is asked again first', async () => {
		const b = await booking({ lastError: null, status: 'cancelled' });
		bank.losesAnswers = true;
		bank.gave = 0;
		await b.refund('43,20');
		expect((await b.load()).refundOwed).toMatchObject({ amount: 4320, upTo: null });
		expect((await press(b, 'otherwise')).said).toBe('Stripe n’a pas répondu pour ce remboursement : redemandez-le d’abord.');
		expect(await closings(b)).toEqual([]);
		expect(await b.alerts()).toEqual([{ kind: 'refund_failed', amount: 4320 }]);
	});

	it('writes nothing once Stripe has given a part back since the page was opened', async () => {
		const b = await booking();
		const { handleRefund } = await import('../../src/lib/server/services/payments');
		await handleRefund({ payment_intent: `pi_${b.id}`, amount: 10000, amount_refunded: 2000 } as never);
		expect((await press(b, 'otherwise')).said).toBe('Le montant à rendre a changé : vérifiez avant de recommencer.');
		expect((await b.load()).refundOwed).toMatchObject({ amount: 2320, upTo: 2320 });
		expect(await closings(b)).toEqual([]);
	});

	it('what Stripe gives back after all is written down, and nothing is given a third time', async () => {
		const b = await booking();
		await press(b, 'otherwise');
		const { handleRefund } = await import('../../src/lib/server/services/payments');
		await handleRefund({ payment_intent: `pi_${b.id}`, amount: 10000, amount_refunded: 4320 } as never);
		expect(await b.refunded()).toBe(4320);
		// 100,00 paid, 43,20 by hand and 43,20 by Stripe: 13,60 are left.
		expect((await b.load()).party.depositPaid).toBe(1360);
		expect(await b.alerts()).toEqual([]);
		await b.call('cancel', { cancelledBy: 'germinal' });
		expect(left()).toBe(1360);
	});

	it('a late payment delivered again does not pay back what was given by hand', async () => {
		const b = await booking({ status: 'expired' });
		await press(b, 'otherwise');
		const { handleCheckoutSuccess } = await import('../../src/lib/server/services/payments');
		await handleCheckoutSuccess({ id: `pi_${b.id}`, payment_intent: `pi_${b.id}`, payment_status: 'paid' } as never);
		expect(bank.asked).toBe(0);
	});

	it('nothing is asked of a payment without a seat once all of it is closed', async () => {
		for (const how of ['otherwise', 'nothing'] as const) {
			await setupTestDatabase();
			const b = await booking({ status: 'expired', lastError: 'Refund failed: {"target":10000,"code":"charge_disputed","message":"Disputed."}' });
			await press(b, how, 10000);
			expect(await b.alerts()).toEqual([]);
		}
	});

	it('takes nothing from a page that names no amount or no answer, nor from the Staff', async () => {
		const b = await booking();
		expect((await b.call('closeRefused', { how: 'otherwise' })).said).toBe('Cette page n’est plus à jour. Rechargez-la.');
		expect((await b.call('closeRefused', { upTo: '4320' })).said).toBe('Cette page n’est plus à jour. Rechargez-la.');
		await expect(press(b, 'otherwise', 4320, { id: b.camille.id, role: 'staff' })).rejects.toMatchObject({ status: 403 });
		expect(await closings(b)).toEqual([]);
	});
});

describe('« Marquer … comme réglé »', () => {
	it('writes nothing when the amount due is no longer the one on the button, and says why', async () => {
		const b = await booking({ lastError: null });
		const shown = String(balanceToCollect((await b.load()).reservation as never));
		await testDb.update(reservations).set({ balanceAmount: 9000, totalAmount: 19000 }).where(eq(reservations.id, b.id));
		expect(await b.call('settleBalance', { amount: shown })).toMatchObject({
			status: 400,
			said: 'Le montant a changé : 90,00 € restent à régler. Rien n’a été marqué.',
		});
		expect(await b.row()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 0 });
		expect(await b.settle()).toMatchObject({ said: 'Solde marqué réglé' });
		expect(await b.row()).toMatchObject({ balanceSettledAmount: 9000 });
	});

	it('says that a colleague settled it first', async () => {
		const b = await booking({ lastError: null });
		const shown = String(balanceToCollect((await b.load()).reservation as never));
		await b.settle();
		expect(await b.call('settleBalance', { amount: shown })).toMatchObject({ status: 400, said: 'Le solde de cette réservation est déjà réglé.' });
	});

	it('takes nothing from a page that names no amount', async () => {
		const b = await booking({ lastError: null });
		expect(await b.call('settleBalance', {})).toMatchObject({ status: 400 });
		expect(await b.row()).toMatchObject({ balanceSettledAt: null });
	});
});

describe('« Annuler » a settlement', () => {
	/** A gift card that has paid `cents` at the door. */
	async function paysAtTheDoor(reservationId: string, cents: number) {
		const [card] = await testDb
			.insert(giftCards)
			.values({ code: 'GERMAAAABBBB', initialAmount: 5000, balance: 5000 - cents, expiresAt: new Date('2199-01-01') })
			.returning();
		await testDb.insert(giftCardLedger).values({ giftCardId: card.id, amount: -cents, reason: 'door', reservationId });
		return async () => (await testDb.select().from(giftCards).where(eq(giftCards.id, card.id)))[0].balance;
	}

	it('works the day after, credits the gift card that settled it, and is in the Journal', async () => {
		const b = await booking({ lastError: null, seatingIn: -30 });
		const balance = await paysAtTheDoor(b.id, 1500);
		// 25.00 on the terminal, then 15.00 by gift card, which settled it.
		await testDb
			.update(reservations)
			.set({ balanceSettledAt: new Date(), balanceSettledBy: b.camille.id, balanceSettledByPayment: true, balanceSettledAmount: 2500, balanceKeptAmount: 2500 })
			.where(eq(reservations.id, b.id));
		const { reservation } = await b.load();
		expect(reservation).toMatchObject({ balanceSettledByName: 'Camille Roussel', lastSettlement: { collected: 0, giftCard: 1500 } });

		const settledAt = reservation.balanceSettledAt!;
		const answers = await Promise.all([b.call('undoSettleBalance', { settledAt }), b.call('undoSettleBalance', { settledAt })]);
		expect(answers.map(({ said }) => said).sort()).toEqual(['Ce règlement était déjà annulé.', 'Le règlement du solde est annulé.']);
		expect(await b.row()).toMatchObject({
			balanceSettledAt: null, balanceSettledBy: null, balanceSettledByPayment: false, balanceSettledAmount: 2500, balanceAmount: 4000,
		});
		expect(await balance()).toBe(5000);
		expect((await b.journal()).filter((line) => line.action === 'reservation.balance_settled_undo')).toMatchObject([
			{ adminId: b.camille.id, metadata: { collected: 0, giftCardCreditedBack: 1500 } },
		]);
	});

	it('leaves what had been paid by gift card before it', async () => {
		const b = await booking({ lastError: null });
		const balance = await paysAtTheDoor(b.id, 1500);
		await b.settle();
		const { reservation } = await b.load();
		expect(reservation.lastSettlement).toEqual({ collected: 2500, giftCard: 0 });
		await b.call('undoSettleBalance', { settledAt: reservation.balanceSettledAt! });
		expect(await b.row()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 0 });
		expect(await balance()).toBe(3500);
	});

	it('is over once the booking is cancelled: a card that can take money again does not take it twice', async () => {
		const b = await booking({ lastError: null });
		const balance = await paysAtTheDoor(b.id, 1500);
		await testDb
			.update(reservations)
			.set({ balanceSettledAt: new Date(), balanceSettledBy: b.camille.id, balanceSettledByPayment: true, balanceSettledAmount: 2500, balanceKeptAmount: 2500 })
			.where(eq(reservations.id, b.id));
		const settledAt = (await b.load()).reservation.balanceSettledAt!;
		await testDb.update(giftCards).set({ expiresAt: new Date(Date.now() - 2 * 86_400_000) });
		await b.call('cancel', { cancelledBy: 'germinal' });
		// The 15.00 of the expired card are to be given back by hand.
		expect(await b.alerts()).toEqual([{ kind: 'gift_card_lost', amount: 1500 }]);

		await testDb.update(giftCards).set({ expiresAt: new Date('2199-01-01') });
		const undone = await b.call('undoSettleBalance', { settledAt });
		expect(undone).toMatchObject({ status: 400, data: { outdated: true } });
		expect(undone.said).toBe('Cette réservation n’est plus confirmée : son règlement ne change plus.');
		expect(await balance()).toBe(3500);
		expect((await b.row()).balanceSettledAmount).toBe(2500);
	});

	it('leaves alone a settlement made since the page was opened', async () => {
		const b = await booking({ lastError: null });
		await b.settle();
		const first = (await b.load()).reservation.balanceSettledAt!;
		await b.call('undoSettleBalance', { settledAt: first });
		await b.settle();
		expect(await b.call('undoSettleBalance', { settledAt: first })).toMatchObject({ status: 400, data: { outdated: true } });
		expect((await b.row()).balanceSettledAmount).toBe(4000);
	});
});

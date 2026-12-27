// @vitest-environment node
//
// Issue 068 — choosing Extras at booking: they are priced into the total
// (all three Deposit rules), the stock is refused when sold out, never
// oversold by concurrent bookings, kept through a party-size change, and
// an Admin quantity change re-prices the Balance only.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { eventExtras, events, eventSessions, payments, reservations, users } from '../../src/lib/server/db/schema';

const ACTOR_ID = '00000000-0000-0000-0000-000000000001';
const seedActor = async () =>
	await testDb.insert(users).values({
		id: ACTOR_ID,
		email: 'extras-admin@example.com',
		firstName: 'Admin',
		lastName: 'Test',
		passwordHash: 'x',
		role: 'admin',
	}).onConflictDoNothing();
import {
	getTestDatabase,
	setupTestDatabase,
	closeTestDatabase,
	seedServiceForSession,
	TEST_DATABASE_URL,
} from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/services/stripe', () => ({
	createCheckoutSession: vi.fn().mockImplementation(() =>
		Promise.resolve({
			id: `cs_test_mock_checkout_session_${crypto.randomUUID()}`,
			url: 'https://checkout.stripe.test/mock',
		})
	),
	cancelCheckoutSession: vi.fn().mockResolvedValue(undefined),
	createRefund: vi.fn(async (_paymentIntentId: string, amount?: number) => ({
		id: 're_test_mock',
		amount: amount ?? 0,
		status: 'succeeded',
	})),
}));

vi.mock('../../src/lib/server/services/ticket-notifications', () => ({
	sendTicketNotifications: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/email', () => ({
	sendRefundEmail: vi.fn().mockResolvedValue(undefined),
	sendCancellationEmail: vi.fn().mockResolvedValue(undefined),
	sendReservationModifiedEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/sms', () => ({
	sendRefundSMS: vi.fn().mockResolvedValue(undefined),
	sendCancellationSMS: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/services/waitlist', () => ({
	notifyWaitlist: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/lib/server/env', () => ({
	env: {
		DATABASE_URL: TEST_DATABASE_URL,
		USE_MOCK_DATA: false,
		PUBLIC_URL: 'http://localhost:5173',
		RESERVATION_EXPIRY_MINUTES: 15,
		STRIPE_SECRET_KEY: 'sk_test_fake',
		STRIPE_WEBHOOK_SECRET: 'whsec_test_fake',
	},
	isStripeEnabled: () => true,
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

type ReservationsModule = typeof import('../../src/lib/server/services/reservations');
type ExtrasModule = typeof import('../../src/lib/server/services/event-extras');
type TransitionsModule = typeof import('../../src/lib/server/services/reservation-transitions');
type PartySizeModule = typeof import('../../src/lib/server/services/party-size');
let svc: ReservationsModule;
let extras: ExtrasModule;
let transitions: TransitionsModule;
let partySize: PartySizeModule;

afterAll(async () => {
	await closeTestDatabase();
});

beforeEach(async () => {
	vi.clearAllMocks();
	svc = await import('../../src/lib/server/services/reservations');
	extras = await import('../../src/lib/server/services/event-extras');
	transitions = await import('../../src/lib/server/services/reservation-transitions');
	partySize = await import('../../src/lib/server/services/party-size');
	await setupTestDatabase();
	await seedActor();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** A published Event with the given Deposit rule, one Seating at €50 a
 * seat, and the given Extras. */
async function seedSession(
	deposit: { depositType: 'none' | 'fixed' | 'percent'; depositValue: number },
	extraRows: { nameFr?: string; nameEn?: string; priceAmount?: number; unit?: 'per_person' | 'per_unit'; stock?: number | null }[] = []
) {
	const startTime = new Date('2099-06-01T18:00:00Z');
	const endTime = new Date('2099-06-01T22:00:00Z');
	const [event] = await testDb
		.insert(events)
		.values({
			titleEn: 'Extras Event',
			titleFr: 'Événement suppléments',
			descriptionEn: 'Test',
			descriptionFr: 'Test',
			startDate: new Date('2099-01-01'),
			endDate: new Date('2099-12-31'),
			locationEn: 'Paris',
			locationFr: 'Paris',
			visibility: 'public',
			...deposit,
		})
		.returning();

	const [session] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: await seedServiceForSession(testDb, event.id, startTime, endTime, { priceAmount: 5000 }),
			titleEn: 'General Admission',
			titleFr: 'Admission Générale',
			startTime,
			endTime,
			totalCapacity: 100,
			availableCapacity: 100,
			published: true,
		})
		.returning();

	const created = await testDb
		.insert(eventExtras)
		.values(extraRows.map((row, index) => ({
			eventId: event.id,
			nameEn: row.nameEn ?? 'Wine pairing',
			nameFr: row.nameFr ?? 'Accord mets-vins',
			priceAmount: row.priceAmount ?? 1500,
			unit: row.unit ?? 'per_unit',
			stock: row.stock === undefined ? null : row.stock,
			position: index,
		})))
		.returning();

	return { event, session, created };
}

function makeInput(sessionId: string, quantity = 1, chosen: { extraId: string; quantity: number }[] = []) {
	return {
		sessionId,
		email: 'guest@example.com',
		name: 'Test Guest',
		quantity,
		extras: chosen,
	};
}

/** Confirm a pending Reservation the way the paid webhook does. */
async function confirmPayment(reservationId: string) {
	const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, reservationId));
	const outcome = await transitions.confirmReservationForPayment({
		reservationId,
		paymentId: payment.id,
		paymentIntentId: `pi_test_${reservationId}`,
	});
	expect(outcome.won).toBe(true);
	await testDb.update(reservations).set({ paymentId: payment.id }).where(eq(reservations.id, reservationId));
	return payment;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('createReservation with extras', () => {
	it('prices extras into the total under a fixed Deposit (per seat unchanged)', async () => {
		const { session, created } = await seedSession({ depositType: 'fixed', depositValue: 2000 }, [
			{ priceAmount: 1500, unit: 'per_unit', stock: 10 },
		]);

		const result = await svc.createReservation(makeInput(session.id, 2, [{ extraId: created[0].id, quantity: 3 }]));

		// 2 × €50 + 3 × €15 = €145; Deposit 2 × €20 = €40.
		expect(result.reservation.totalAmount).toBe(14500);
		expect(result.reservation.depositAmount).toBe(4000);
		expect(result.reservation.balanceAmount).toBe(10500);
		const snapshots = await extras.loadReservationExtras(result.reservation.id);
		expect(snapshots).toHaveLength(1);
		expect(snapshots[0]).toMatchObject({ eventExtraId: created[0].id, unitPrice: 1500, unit: 'per_unit', quantity: 3 });
		// Stripe charges the Deposit.
		expect(result.checkoutUrl).toBe('https://checkout.stripe.test/mock');
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, result.reservation.id));
		expect(payment.amount).toBe(4000);
	});

	it('a percentage Deposit covers the extras; none leaves it all on the Balance', async () => {
		const percent = await seedSession({ depositType: 'percent', depositValue: 50 }, [
			{ priceAmount: 1500, unit: 'per_unit', stock: 10 },
		]);
		const a = await svc.createReservation(makeInput(percent.session.id, 2, [{ extraId: percent.created[0].id, quantity: 2 }]));
		// Total €130, Deposit €65.
		expect(a.reservation.totalAmount).toBe(13000);
		expect(a.reservation.depositAmount).toBe(6500);
		expect(a.reservation.balanceAmount).toBe(6500);

		const none = await seedSession({ depositType: 'none', depositValue: 0 }, [
			{ priceAmount: 1500, unit: 'per_unit', stock: 10 },
		]);
		const b = await svc.createReservation(makeInput(none.session.id, 2, [{ extraId: none.created[0].id, quantity: 2 }]));
		// Confirmed at once, nothing online, extras in the Balance.
		expect(b.reservation.status).toBe('confirmed');
		expect(b.reservation.totalAmount).toBe(13000);
		expect(b.reservation.depositAmount).toBe(0);
		expect(b.reservation.balanceAmount).toBe(13000);
	});

	it('a per-person extra takes the party size, ignoring the client quantity', async () => {
		const { session, created } = await seedSession({ depositType: 'percent', depositValue: 100 }, [
			{ priceAmount: 2000, unit: 'per_person', stock: null },
		]);

		const result = await svc.createReservation(makeInput(session.id, 3, [{ extraId: created[0].id, quantity: 1 }]));

		const snapshots = await extras.loadReservationExtras(result.reservation.id);
		expect(snapshots[0].quantity).toBe(3);
		expect(result.reservation.totalAmount).toBe(3 * 5000 + 3 * 2000);
	});

	it('refuses a sold-out extra with its name, and books nothing', async () => {
		const { session, created } = await seedSession({ depositType: 'percent', depositValue: 100 }, [
			{ priceAmount: 1500, stock: 2 },
		]);

		await expect(svc.createReservation(makeInput(session.id, 1, [{ extraId: created[0].id, quantity: 2 }])))
			.resolves.toBeDefined();
		await expect(svc.createReservation(makeInput(session.id, 1, [{ extraId: created[0].id, quantity: 1 }])))
			.rejects.toMatchObject({ name: 'ExtraSoldOutError' });

		const booked = await testDb.select().from(reservations);
		expect(booked).toHaveLength(1);
	});

	it('two concurrent bookings never oversell the last unit', async () => {
		const { session, created } = await seedSession({ depositType: 'percent', depositValue: 100 }, [
			{ priceAmount: 1500, stock: 1 },
		]);

		const results = await Promise.allSettled([
			svc.createReservation(makeInput(session.id, 1, [{ extraId: created[0].id, quantity: 1 }])),
			svc.createReservation(makeInput(session.id, 1, [{ extraId: created[0].id, quantity: 1 }])),
		]);
		const won = results.filter((r) => r.status === 'fulfilled');
		const lost = results.filter((r) => r.status === 'rejected');
		expect(won).toHaveLength(1);
		expect(lost).toHaveLength(1);
		expect((lost[0] as PromiseRejectedResult).reason.name).toBe('ExtraSoldOutError');
	});

	it('a party-size change keeps the extras total (per-person keeps its quantity)', async () => {
		const { session, created } = await seedSession({ depositType: 'fixed', depositValue: 2000 }, [
			{ priceAmount: 1500, unit: 'per_unit', stock: 10 },
		]);

		const result = await svc.createReservation(makeInput(session.id, 2, [{ extraId: created[0].id, quantity: 2 }]));
		await confirmPayment(result.reservation.id);
		// Total €130 = €100 meal + €30 extras; Deposit paid €40.

		const change = await partySize.changeGuests({
			reservationId: result.reservation.id,
			quantity: 4,
			actorId: ACTOR_ID,
		});
		expect(change.ok).toBe(true);
		if (!change.ok) return;
		// Meal scales to €200, extras stay €30: total €230, Balance €190.
		expect(change.total).toBe(23000);
		expect(change.balance).toBe(19000);

		const snapshots = await extras.loadReservationExtras(result.reservation.id);
		expect(snapshots[0].quantity).toBe(2);
	});

	it('an Admin quantity change re-prices the Balance only', async () => {
		const { session, created } = await seedSession({ depositType: 'fixed', depositValue: 2000 }, [
			{ priceAmount: 1500, unit: 'per_unit', stock: 10 },
		]);

		const result = await svc.createReservation(makeInput(session.id, 2, [{ extraId: created[0].id, quantity: 2 }]));
		await confirmPayment(result.reservation.id);
		// Total €130, Deposit paid €40, Balance €90.

		const change = await extras.changeReservationExtras({
			reservationId: result.reservation.id,
			quantities: [{ extraId: created[0].id, quantity: 4 }],
			actorId: ACTOR_ID,
		});
		expect(change.ok).toBe(true);
		if (!change.ok) return;
		// Extras €30 → €60: total €160, Deposit unchanged €40, Balance €120.
		expect(change.total).toBe(16000);
		expect(change.balance).toBe(12000);

		const [row] = await testDb.select().from(reservations).where(eq(reservations.id, result.reservation.id));
		expect(row.totalAmount).toBe(16000);
		expect(row.depositAmount).toBe(4000);
		expect(row.balanceAmount).toBe(12000);
		const snapshots = await extras.loadReservationExtras(result.reservation.id);
		expect(snapshots[0].quantity).toBe(4);
	});

	it('one more extra on a settled Reservation is all that is owed, and one less is given back', async () => {
		const { session, created } = await seedSession({ depositType: 'none', depositValue: 0 }, [
			{ priceAmount: 3500, unit: 'per_unit', stock: 10 },
		]);
		const { reservation } = await svc.createReservation(makeInput(session.id, 2, [{ extraId: created[0].id, quantity: 1 }]));
		// Total and Balance €135, collected on the terminal.
		const balance = await import('../../src/lib/server/services/balance');
		expect(await balance.settleBalanceAsAdmin({ reservationId: reservation.id, actorId: ACTOR_ID })).toEqual({ ok: true });
		const change = (quantity: number) =>
			extras.changeReservationExtras({
				reservationId: reservation.id,
				quantities: [{ extraId: created[0].id, quantity }],
				actorId: ACTOR_ID,
			});
		const read = async () => (await testDb.select().from(reservations).where(eq(reservations.id, reservation.id)))[0];

		expect(await change(2)).toMatchObject({ ok: true, balance: 17000, onSite: { alreadyPaid: 13500, toCollect: 3500 } });
		expect(await read()).toMatchObject({ balanceSettledAt: null, balanceSettledAmount: 13500 });

		expect(await change(0)).toMatchObject({ ok: true, balance: 10000, onSite: { toCollect: 0, toGiveBack: 3500 } });
		const row = await read();
		expect(row.balanceSettledAmount).toBe(10000);
		expect(row.balanceSettledAt).not.toBeNull();
	});
});

describe('changeReservationExtras: what the Reservation does not have yet', () => {
	/** A wine pairing at 35,00 € and bread at 12,00 €, a party of 2 that bought neither, nothing paid online. */
	async function setup(breadStock: number | null = null) {
		const seeded = await seedSession({ depositType: 'none', depositValue: 0 }, [
			{ nameFr: 'Accord mets et vins', priceAmount: 3500, unit: 'per_person' },
			{ nameFr: 'Pain à emporter', priceAmount: 1200, stock: breadStock },
		]);
		const [wine, bread] = seeded.created;
		const book = async (chosen: { extraId: string; quantity: number }[] = []) => {
			const { reservation } = await svc.createReservation(makeInput(seeded.session.id, 2, chosen));
			return reservation.id;
		};
		return { ...seeded, wine, bread, book };
	}
	const change = (reservationId: string, extraId: string, quantity: number, rest: object = {}) =>
		extras.changeReservationExtras({ reservationId, quantities: [{ extraId, quantity, ...rest }], actorId: ACTOR_ID });
	const read = async (id: string) => (await testDb.select().from(reservations).where(eq(reservations.id, id)))[0];
	const lines = async (id: string) =>
		(await extras.loadReservationExtras(id)).map(({ nameFr, unitPrice, quantity }) => ({ nameFr, unitPrice, quantity }));
	const reprice = (id: string, priceAmount: number, nameFr: string) =>
		testDb.update(eventExtras).set({ priceAmount, nameFr }).where(eq(eventExtras.id, id));

	it('adds an Extra never bought, at the name and price of today; those bought keep theirs', async () => {
		const { wine, bread, book, event } = await setup();
		const id = await book([{ extraId: wine.id, quantity: 2 }]);
		await reprice(wine.id, 4000, 'Accord nouveau');
		await reprice(bread.id, 1500, 'Pain du jour');

		expect(await change(id, bread.id, 1)).toMatchObject({ ok: true, total: 18500, balance: 18500 });
		expect(await change(id, wine.id, 3)).toMatchObject({ ok: true, total: 22000 });
		expect(await lines(id)).toEqual([
			{ nameFr: 'Accord mets et vins', unitPrice: 3500, quantity: 3 },
			{ nameFr: 'Pain du jour', unitPrice: 1500, quantity: 1 },
		]);
		expect(await read(id)).toMatchObject({ totalAmount: 22000, depositAmount: 0, balanceAmount: 22000 });
		expect((await extras.loadReservationExtraChoices(id, event.id)).map((c) => [c.nameFr, c.unitPrice, c.quantity])).toEqual([
			['Accord mets et vins', 3500, 3],
			['Pain du jour', 1500, 1],
		]);
	});

	it('adds again one that was set to 0', async () => {
		const { wine, book, event } = await setup();
		const id = await book([{ extraId: wine.id, quantity: 2 }]);
		await change(id, wine.id, 0);
		expect(await lines(id)).toEqual([]);
		expect((await extras.loadReservationExtraChoices(id, event.id))[0]).toMatchObject({ quantity: 0, unitPrice: 3500 });
		expect(await change(id, wine.id, 2)).toMatchObject({ ok: true, total: 17000 });
	});

	it('keeps one taken off sale where it was bought, and sells it to nobody else', async () => {
		const { wine, bread, book, event } = await setup();
		const id = await book([{ extraId: wine.id, quantity: 2 }]);
		const other = await book();
		await testDb.update(eventExtras).set({ active: false }).where(eq(eventExtras.id, wine.id));

		expect((await extras.loadReservationExtraChoices(id, event.id)).map((c) => [c.extraId, c.quantity, c.onSale])).toEqual([
			[bread.id, 0, true],
			[wine.id, 2, false],
		]);
		expect((await extras.loadReservationExtraChoices(other, event.id)).map((c) => c.extraId)).toEqual([bread.id]);
		expect(await change(other, wine.id, 1)).toEqual({ ok: false, error: '« Accord mets et vins » n’est plus en vente.' });
		expect(await change(id, wine.id, 1)).toMatchObject({ ok: true });
	});

	it('refuses beyond the stock, and says what is left of it', async () => {
		const { bread, book, event } = await setup(3);
		const id = await book();
		const other = await book([{ extraId: bread.id, quantity: 2 }]);
		expect((await extras.loadReservationExtraChoices(id, event.id))[1].remaining).toBe(1);
		expect(await change(id, bread.id, 2)).toEqual({ ok: false, error: '« Pain à emporter » n’est plus disponible en quantité suffisante.' });
		expect(await lines(id)).toEqual([]);
		expect(await read(id)).toMatchObject({ totalAmount: 10000 });
		// Lowered even once the stock was cut under what is booked.
		await testDb.update(eventExtras).set({ stock: 0 }).where(eq(eventExtras.id, bread.id));
		expect(await change(other, bread.id, 1)).toMatchObject({ ok: true });
	});

	it('refuses an Extra of another Event', async () => {
		const { book } = await setup();
		const id = await book();
		const elsewhere = await seedSession({ depositType: 'none', depositValue: 0 }, [{}]);
		expect(await change(id, elsewhere.created[0].id, 1)).toEqual({ ok: false, error: 'Ce supplément n’est pas proposé pour cet événement.' });
		expect(await lines(id)).toEqual([]);
		expect(await read(id)).toMatchObject({ totalAmount: 10000 });
	});

	it('gives the last one in stock to one of two people', async () => {
		const { bread, book } = await setup(1);
		const [first, second] = [await book(), await book()];
		const results = await Promise.all([change(first, bread.id, 1), change(second, bread.id, 1)]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(results.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining('n’est plus disponible') });
		expect([...(await lines(first)), ...(await lines(second))]).toHaveLength(1);
	});

	it('lets one of two Admins change a Reservation, and tells the other', async () => {
		const { wine, bread, book } = await setup();
		const id = await book();
		const results = await Promise.all([change(id, wine.id, 2, { shown: 0 }), change(id, wine.id, 1, { shown: 0 })]);
		expect(results.filter((r) => r.ok)).toHaveLength(1);
		expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: 'La réservation a changé entre-temps. Vérifiez, puis recommencez.' });
		// The bread a colleague added is not taken off by a page that shows none.
		await change(id, bread.id, 1);
		const stale = await extras.changeReservationExtras({
			reservationId: id,
			quantities: [{ extraId: bread.id, quantity: 0, shown: 0 }],
			actorId: ACTOR_ID,
		});
		expect(stale.ok).toBe(false);
		expect((await lines(id)).map((l) => l.nameFr)).toContain('Pain à emporter');
	});

	it('writes nothing when the figures read before the click are no longer right', async () => {
		const { bread, book } = await setup();
		const id = await book();
		await reprice(bread.id, 1500, 'Pain à emporter');
		const seen = { total: 11200, toCollect: 11200, giftCardCredit: 0, toGiveBack: 0 };
		const stale = await extras.changeReservationExtras({
			reservationId: id,
			quantities: [{ extraId: bread.id, quantity: 1, shown: 0 }],
			expected: seen,
			actorId: ACTOR_ID,
		});
		expect(stale.ok).toBe(false);
		expect(await lines(id)).toEqual([]);
	});

	it('gives nothing to pay for an Extra added to a Comp', async () => {
		const { bread, book } = await setup();
		const id = await book();
		await testDb.update(reservations).set({ isComp: true, totalAmount: 0, balanceAmount: 0 }).where(eq(reservations.id, id));
		expect(await change(id, bread.id, 2)).toMatchObject({ ok: true, total: 0, balance: 0 });
		expect(await lines(id)).toEqual([{ nameFr: 'Pain à emporter', unitPrice: 0, quantity: 2 }]);
	});

	it('the page sends no price, and a blank field takes nothing off', async () => {
		const { bread, book } = await setup();
		const id = await book([{ extraId: bread.id, quantity: 1 }]);
		const { actions, load } = await import('../../src/routes/(admin)/admin/reservations/[id]/+page.server');
		const user = { id: ACTOR_ID, role: 'admin' };
		const send = async (fields: Record<string, string>) =>
			(await actions.changeExtras({
				request: new Request('http://x/', { method: 'POST', body: new URLSearchParams(fields) }),
				locals: { user },
				params: { id },
			} as never)) as { status?: number; message?: string; data?: { error: string } };
		const figures = { expected_total: '12400', expected_collect: '12400', expected_gift: '0', expected_back: '0' };
		const page = (await load({ params: { id }, locals: { user } } as never)) as { extraChoices: { quantity: number }[] };
		expect(page.extraChoices.map((c) => c.quantity)).toEqual([0, 1]);

		expect(await send({ [`extra_${bread.id}`]: '', [`shown_${bread.id}`]: '1', ...figures })).toMatchObject({
			status: 400,
			data: { error: 'Quantité de supplément invalide.' },
		});
		expect(await send({ [`extra_${bread.id}`]: '2' })).toMatchObject({ status: 400 });
		expect(await send({ [`extra_${bread.id}`]: '2', [`shown_${bread.id}`]: '1', ...figures })).toMatchObject({
			message: expect.stringContaining('Suppléments modifiés.'),
		});
		expect(await lines(id)).toEqual([{ nameFr: 'Pain à emporter', unitPrice: 1200, quantity: 2 }]);
	});
});

// @vitest-environment node
/**
 * The money of an Event, read by an Admin in five places: Bilan, the tab
 * « Bilan » of the Event, Analytiques, and the two files. Each says what was
 * received less what was given back, once.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import { eq } from 'drizzle-orm';
import { auditLog, disputes, events, eventSessions, giftCardLedger, giftCards, payments, reservations, users } from '../../src/lib/server/db/schema';
import { addDays, dayOf } from '../../src/lib/utils/event-time';
import { closeTestDatabase, getTestDatabase, seedServiceForSession, setupTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false, PUBLIC_URL: 'http://localhost:5173' },
	config: { reservations: { maxTicketsPerReservation: 10 } },
	isStripeEnabled: () => false,
	isAWSConfigured: () => false,
	isBrevoConfigured: () => false,
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn(), withTimeout: vi.fn(), getQueryStats: vi.fn() }));

// Compiling the pages and their icons takes seconds the first time: not on the clock of the first test.
beforeAll(async () => {
	await import('../../src/routes/(admin)/admin/bilan/+page.svelte');
	await import('../../src/routes/(admin)/admin/events/[id]/Bilan.svelte');
	await import('../../src/routes/(admin)/admin/analytics/+page.svelte');
}, 120_000);
beforeEach(async () => {
	await setupTestDatabase();
});
afterAll(async () => {
	await closeTestDatabase();
});

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
/** As the files and the days of Analytiques write it: a day in Paris. */
const dateOf = (days: number) => addDays(dayOf(new Date(), 'Europe/Paris'), -days);

/** An Event that ended two days ago, with one Seating. */
async function pastEvent(titleFr: string) {
	const [event] = await testDb
		.insert(events)
		.values({ titleFr, titleEn: `${titleFr} (en)`, startDate: daysAgo(2), endDate: daysAgo(2), visibility: 'public', depositType: 'fixed', depositValue: 2000 })
		.returning();
	const startTime = daysAgo(2);
	const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);
	const [seating] = await testDb
		.insert(eventSessions)
		.values({
			eventId: event.id,
			serviceId: await seedServiceForSession(testDb, event.id, startTime, endTime),
			startTime, endTime, totalCapacity: 40, availableCapacity: 40, published: true,
		})
		.returning();
	return { id: event.id, seatingId: seating.id };
}

let seq = 0;
/** A Reservation and all that was paid for it, in cents. */
async function booking(
	seatingId: string,
	paid: {
		places: number;
		status?: 'pending' | 'confirmed' | 'cancelled' | 'expired';
		currency?: string;
		/** Paid online with a bank card, and given back on it. */
		card?: number;
		cardBack?: number;
		cardStatus?: (typeof payments.$inferInsert)['status'];
		/** Paid online with a gift card, and put back on it. */
		giftCard?: number;
		giftCardBack?: number;
		/** The Balance, on the terminal and with a gift card. */
		terminal?: number;
		giftCardAtDoor?: number;
		daysAgo?: number;
	}
) {
	const { places, status = 'confirmed', currency = 'EUR', card = 0, cardBack = 0, giftCard = 0, giftCardBack = 0, terminal = 0, giftCardAtDoor = 0 } = paid;
	const n = ++seq;
	const createdAt = daysAgo(paid.daysAgo ?? 10);
	const deposit = card + giftCard;
	const balance = terminal + giftCardAtDoor;
	const [reservation] = await testDb
		.insert(reservations)
		.values({
			eventSessionId: seatingId, guestName: `Client ${n}`, guestEmail: `client${n}@example.com`, quantity: places, currency, status,
			totalAmount: deposit + balance, depositAmount: deposit, balanceAmount: balance, giftCardAmount: giftCard,
			balanceSettledAmount: terminal, balanceSettledAt: balance ? daysAgo(2) : null,
			confirmedAt: status === 'confirmed' || status === 'cancelled' ? createdAt : null,
			accessToken: `atk-once-${n}`, expiresAt: createdAt, createdAt,
		})
		.returning();
	if (card) {
		await testDb.insert(payments).values({
			reservationId: reservation.id, stripePaymentIntentId: `pi-once-${n}`, idempotencyKey: `idk-once-${n}`,
			amount: card, refundedAmount: cardBack, currency, createdAt,
			status: paid.cardStatus ?? (cardBack === 0 ? 'succeeded' : cardBack === card ? 'refunded' : 'partially_refunded'),
		});
	}
	if (giftCard || giftCardAtDoor) {
		const [{ id: giftCardId }] = await testDb
			.insert(giftCards)
			.values({ code: `GERM-ONCE-${String(n).padStart(4, '0')}`, initialAmount: 50000, balance: 50000 - giftCard + giftCardBack - giftCardAtDoor, expiresAt: new Date('2199-01-01') })
			.returning();
		const line = { giftCardId, reservationId: reservation.id, createdAt };
		if (giftCard) await testDb.insert(giftCardLedger).values({ ...line, amount: -giftCard, reason: 'booking' });
		if (giftCardBack) await testDb.insert(giftCardLedger).values({ ...line, amount: giftCardBack, reason: 'refund' });
		if (giftCardAtDoor) await testDb.insert(giftCardLedger).values({ ...line, amount: -giftCardAtDoor, reason: 'door' });
	}
	return reservation.id;
}

const asAdmin = (address: string, params = {}) =>
	({ url: new URL(address, 'http://localhost'), params, locals: { user: { id: 'a1', role: 'admin' } } }) as never;
const draw = (page: unknown, data: unknown) => render(page as Component<{ data: unknown }>, { props: { data } }).body;
/** What a page says, on one line, its spaces made plain. */
const plain = (html: string) => html.replace(/<!--.*?-->/g, '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

async function readBilan() {
	const { load } = await import('../../src/routes/(admin)/admin/bilan/+page.server');
	const { default: page } = await import('../../src/routes/(admin)/admin/bilan/+page.svelte');
	return plain(draw(page, await load(asAdmin('/admin/bilan?periode=tout'))));
}
async function readTab(id: string) {
	const { load } = await import('../../src/routes/(admin)/admin/events/[id]/+page.server');
	const { default: tab } = await import('../../src/routes/(admin)/admin/events/[id]/Bilan.svelte');
	return plain(draw(tab, await load(asAdmin(`/admin/events/${id}`, { id }))));
}
async function drawAnalytiques(range: string) {
	const { load } = await import('../../src/routes/(admin)/admin/analytics/+page.server');
	const { default: page } = await import('../../src/routes/(admin)/admin/analytics/+page.svelte');
	const body = draw(page, await load(asAdmin(`/admin/analytics?range=${range}`)));
	return { body, text: plain(body) };
}
const readAnalytiques = async (range = 'all') => (await drawAnalytiques(range)).text;

/** A file as Excel gets it: its first bytes, then its lines, which TextDecoder gives without the mark. */
async function file(response: Response) {
	const bytes = new Uint8Array(await response.arrayBuffer());
	return { mark: [...bytes.slice(0, 3)], lines: new TextDecoder().decode(bytes).split('\n') };
}
async function bilanFile() {
	const { GET } = await import('../../src/routes/(admin)/admin/export/bilan/+server');
	return file(await GET(asAdmin('/admin/export/bilan?periode=tout')));
}
async function analytiquesFile(range = 'all') {
	const { GET } = await import('../../src/routes/(admin)/admin/export/analytics/+server');
	return file(await GET(asAdmin(`/admin/export/analytics?range=${range}`)));
}

describe('an Event of 1 000 € paid, 96 € given back in full and 28,50 € in part', () => {
	// 400,00 + 96,00 + 504,00 = 1 000,00 received; 96,00 + 28,50 = 124,50 given back; 875,50 left.
	// In 2 orders. The three Reservations are still confirmed: 4 + 2 + 5 = 11 places.
	let id: string;
	beforeEach(async () => {
		const event = await pastEvent('Braises');
		id = event.id;
		await booking(event.seatingId, { places: 4, card: 40000 });
		await booking(event.seatingId, { places: 2, card: 9600, cardBack: 9600 });
		await booking(event.seatingId, { places: 5, card: 50400, cardBack: 2850 });
	});

	it('brings 875,50 € on Bilan, on its line and in the total', async () => {
		const page = await readBilan();
		expect(page).toMatch(/Braises Terminé le .*? — 875,50 € Total /);
		expect(page).toMatch(/ Total \d.*? 875,50 € Moyennes/);
	});

	it('brings 875,50 € on its own tab', async () => {
		expect(await readTab(id)).toContain('Acomptes conservés 875,50 € Remboursements 124,50 € Soldes encaissés 0,00 €');
	});

	it('brings 875,50 € on Analytiques, with its places and its orders', async () => {
		const page = await readAnalytiques();
		expect(page).toContain('875,50 € Payé en ligne');
		expect(page).toContain('11 Places vendues');
		expect(page).toContain('2 Paiements Réussis');
		expect(page).toContain('1 Braises 875,50 € 11 2 100 %');
	});

	it('brings 875.50 in both files', async () => {
		const [header, line] = (await bilanFile()).lines;
		expect(header.split(',').slice(-5)).toEqual(['Devise', 'Acomptes conservés', 'Remboursements', 'Soldes encaissés', 'Argent']);
		expect(line.split(',').slice(-5)).toEqual(['EUR', '875.50', '124.50', '0.00', '875.50']);

		const { lines } = await analytiquesFile();
		expect(lines).toContain('Payé en ligne,875.50,EUR');
		expect(lines).toContain('Places vendues,11,');
		expect(lines).toContain('Braises,875.50,EUR,11,2,100%');
	});
});

describe('an Event paid in every way', () => {
	// In EUR, received online / given back / kept / places kept:
	//   bank card                       120,00 /  0,00 / 120,00 / 2   Balance: 80,00 on the terminal + 15,00 by gift card
	//   bank card, a part given back    114,00 / 28,50 /  85,50 / 3
	//   bank card, all given back        96,00 / 96,00 /   0,00 / 0   (4 places leave)
	//   gift card alone                  50,00 /  0,00 /  50,00 / 1
	//   gift card 40,00 + card 60,00    100,00 / 10,00 /  90,00 / 2   (10,00 put back on the gift card)
	//   cancelled, Deposit kept          30,00 /  0,00 /  30,00 / 0   (5 places leave; its Balance, 70,00, was given back)
	//   expired, gift card put back      never sold: counts nowhere
	//   payment under way                nothing received yet
	//   total                           510,00 /134,50 / 375,50 / 8   in 5 orders; on site 95,00; in all 470,50
	// In USD: 200,00 / 50,00 / 150,00 / 2 in 1 order; on site 25,00; in all 175,00.
	let id: string;
	beforeEach(async () => {
		const { id: eventId, seatingId } = await pastEvent('Table d’hiver');
		id = eventId;
		await booking(seatingId, { places: 2, card: 12000, terminal: 8000, giftCardAtDoor: 1500 });
		await booking(seatingId, { places: 3, card: 11400, cardBack: 2850 });
		await booking(seatingId, { places: 4, card: 9600, cardBack: 9600 });
		await booking(seatingId, { places: 1, giftCard: 5000, daysAgo: 5 });
		await booking(seatingId, { places: 2, card: 6000, giftCard: 4000, giftCardBack: 1000, daysAgo: 5 });
		// More than 30 days ago: 30,00 € out of the period of Analytiques.
		await booking(seatingId, { places: 5, status: 'cancelled', card: 3000, terminal: 7000, daysAgo: 40 });
		await booking(seatingId, { places: 6, status: 'expired', giftCard: 4500, giftCardBack: 4500, card: 1000, cardStatus: 'failed' });
		await booking(seatingId, { places: 7, status: 'pending', giftCard: 2000, card: 7700, cardStatus: 'pending' });
		await booking(seatingId, { places: 2, currency: 'USD', card: 20000, cardBack: 5000, terminal: 2500 });
		// Another one, so that each keeps its own money.
		const other = await pastEvent('Fournée');
		await booking(other.seatingId, { places: 1, card: 1000, terminal: 700, daysAgo: 40 });
	});

	it('Bilan: each currency apart, on the line and in the total', async () => {
		const page = await readBilan();
		expect(page).toMatch(/Table d’hiver Terminé le [^€]*? — 470,50 € 175,00 \$US /);
		expect(page).toMatch(/Fournée Terminé le [^€]*? — 17,00 € /);
		// 470,50 + 17,00.
		expect(page).toMatch(/ Total \d[^€]*? 487,50 € 175,00 \$US Moyennes/);
	});

	it('Bilan asks the database as many times for three Events as for two', async () => {
		const { getPastEventsBilan } = await import('../../src/lib/server/services/attendance');
		const asked = vi.spyOn(testDb, 'select');
		expect(await getPastEventsBilan('tout')).toHaveLength(2);
		const forTwo = asked.mock.calls.length;
		await pastEvent('Braises');
		asked.mockClear();
		expect(await getPastEventsBilan('tout')).toHaveLength(3);
		expect(asked.mock.calls.length).toBe(forTwo);
		asked.mockRestore();
	});

	it('the tab: the same, in three figures', async () => {
		const tab = await readTab(id);
		expect(tab).toContain('EUR Acomptes conservés 375,50 € Remboursements 134,50 € Soldes encaissés 95,00 €');
		expect(tab).toContain('USD Acomptes conservés 150,00 $US Remboursements 50,00 $US Soldes encaissés 25,00 $US');
	});

	it('Analytiques, with no limit of time: what the Event kept online, and the places still held', async () => {
		const page = await readAnalytiques();
		// 375,50 + 10,00 of the other one.
		expect(page).toContain('385,50 € · 150,00 $US Payé en ligne');
		// The full price of the confirmed ones: 215 + 114 + 96 + 50 + 100 + 17 over 6, and 225 over 1.
		expect(page).toContain('98,67 € · 225,00 $US Réservation moyenne');
		// Their places: 2 + 3 + 4 + 1 + 2, 1 of the other one, 2 in USD.
		expect(page).toContain('15 Places vendues');
		// The one given back in full, the one that failed and the one under way are not among them.
		expect(page).toContain('7 Paiements Réussis sur 10 total');
		expect(page).toContain('Table d’hiver 375,50 € 12 5 97 %');
		expect(page).toContain('Table d’hiver 150,00 $US 2 1 100 %');
	});

	it('the file of Bilan: one line per currency, nothing taken off twice', async () => {
		const { mark, lines } = await bilanFile();
		expect(mark).toEqual([0xef, 0xbb, 0xbf]);
		expect(lines[0]).toBe(
			'Événement,Dernière séance,Réservés,Arrivés,No-shows,Walk-ins,Invitations,Capacité,Remplissage,No-show,Devise,Acomptes conservés,Remboursements,Soldes encaissés,Argent'
		);
		const money = (title: string) => lines.filter((line) => line.startsWith(title)).map((line) => line.split(',').slice(-5).join(','));
		expect(money('Table d’hiver')).toEqual(['EUR,375.50,134.50,95.00,470.50', 'USD,150.00,50.00,25.00,175.00']);
		expect(money('Fournée')).toEqual(['EUR,10.00,0.00,7.00,17.00']);
	});

	it('the file of Analytiques: the figures of the page, for its period', async () => {
		// The 30 days leave out the two payments of 40 days ago: 375,50 - 30,00 = 345,50 in 4 orders.
		const { body, text } = await drawAnalytiques('30d');
		expect(text).toContain('345,50 € · 150,00 $US Payé en ligne');
		expect(body).toContain('href="/admin/export/analytics?range=30d"');

		const { mark, lines } = await analytiquesFile('30d');
		expect(mark).toEqual([0xef, 0xbb, 0xbf]);
		expect(lines).toEqual([
			'Indicateur,Valeur,Devise',
			`Période,30 jours (du ${dateOf(29)} au ${dateOf(0)}),`,
			'Payé en ligne,345.50,EUR',
			'Payé en ligne,150.00,USD',
			// 575,00 / 5 Reservations.
			'Réservation moyenne,115.00,EUR',
			'Réservation moyenne,225.00,USD',
			'Places vendues,14,',
			'Paiements Réussis,5,',
			'Paiements Échoués,1,',
			// 1 out of the 6 that were paid.
			'Taux de Remboursement,16.7%,',
			'Billets / Commande,2.0,',
			'Invitations,0,',
			'',
			'Jour,Payé en ligne,Devise',
			// 120,00 + 85,50.
			`${dateOf(10)},205.50,EUR`,
			`${dateOf(10)},150.00,USD`,
			// 50,00 + 90,00.
			`${dateOf(5)},140.00,EUR`,
			'',
			'Événement,Payé en ligne,Devise,Places,Commandes,Part',
			'Table d’hiver,345.50,EUR,12,4,100%',
			'Table d’hiver,150.00,USD,2,1,100%',
		]);
	});

	it('an unknown period is the one of 30 days, on the page and in the file', async () => {
		expect(await readAnalytiques('nope')).toBe(await readAnalytiques('30d'));
		expect((await analytiquesFile('nope')).lines).toEqual((await analytiquesFile('30d')).lines);
	});
});

describe('money that Stripe can no longer give back', () => {
	// Received: 120,00 (bank card, 2 places) + 50,00 (gift card, 3 places, cancelled) + 90,00 (bank card, 1 place) = 260,00.
	let id: string, refused: string, lost: string, disputed: string;
	let adminId: string;
	beforeEach(async () => {
		const event = await pastEvent('Braises');
		id = event.id;
		refused = await booking(event.seatingId, { places: 2, card: 12000 });
		lost = await booking(event.seatingId, { places: 3, status: 'cancelled', giftCard: 5000 });
		disputed = await booking(event.seatingId, { places: 1, card: 9000 });
		await testDb
			.update(payments)
			.set({ lastError: 'Refund failed: {"target":4320,"code":"charge_disputed","message":"Charged back."}' })
			.where(eq(payments.reservationId, refused));
		// What the card could not take: 20,00 paid at the door first, then 30,00 of the Deposit.
		for (const [minutes, owedOtherwise, door] of [[2, 2000, true], [1, 3000, false]] as const) {
			await testDb.insert(auditLog).values({
				action: 'reservation.refund_failed', entityType: 'reservation', entityId: lost,
				createdAt: new Date(Date.now() - minutes * 60_000), metadata: { amount: 0, owedOtherwise, ...(door ? { door } : {}) },
			});
		}
		[{ id: adminId }] = await testDb
			.insert(users)
			.values({ email: `${crypto.randomUUID()}@example.com`, firstName: 'Camille', lastName: 'Roussel', passwordHash: 'x', role: 'admin' })
			.returning();
	});

	const close = async (how: 'otherwise' | 'nothing', reservationId = refused, upTo = 4320) => {
		const { closeRefusedRefund } = await import('../../src/lib/server/services/refund-failure');
		expect(await closeRefusedRefund({ reservationId, upTo, how, actorId: adminId })).toMatchObject({ ok: true });
	};
	const giveByHand = async (upTo: number) => {
		const { recordGivenOtherwise } = await import('../../src/lib/server/services/deposit');
		expect(await recordGivenOtherwise({ reservationId: lost, upTo, actorId: adminId })).toMatchObject({ ok: true });
	};
	const dispute = async (reservationId: string, amount: number, status: (typeof disputes.$inferInsert)['status']) => {
		const [payment] = await testDb.select().from(payments).where(eq(payments.reservationId, reservationId));
		await testDb.insert(disputes).values({ paymentId: payment.id, stripeDisputeId: `dp_${++seq}`, status, amount });
	};

	/** The same two amounts, in the five places. */
	async function reads(kept: string, givenBack: string) {
		const comma = (amount: string) => amount.replace('.', ',');
		expect(await readBilan()).toMatch(new RegExp(`Braises Terminé le [^€]*? — ${comma(kept)} € Total `));
		expect(await readTab(id)).toContain(`Acomptes conservés ${comma(kept)} € Remboursements ${comma(givenBack)} € `);
		expect(await readAnalytiques()).toContain(`${comma(kept)} € Payé en ligne`);
		expect((await bilanFile()).lines[1].split(',').slice(-5)).toEqual(['EUR', kept, givenBack, '0.00', kept]);
		expect((await analytiquesFile()).lines).toContain(`Payé en ligne,${kept},EUR`);
	}

	it('a refused refund given by another means counts as given back, once', async () => {
		await reads('260.00', '0.00');
		await close('otherwise');
		await reads('216.80', '43.20');
		await close('otherwise');
		await reads('216.80', '43.20');
	});

	it('« Plus rien à rendre » changes nothing by itself', async () => {
		await close('nothing');
		await reads('260.00', '0.00');
	});

	it('what a gift card could not take counts once given, and only the part of the Deposit', async () => {
		// The oldest is closed first: the 20,00 of the door, out of « Soldes encaissés » already.
		await giveByHand(2000);
		await reads('260.00', '0.00');
		await giveByHand(5000);
		await reads('230.00', '30.00');
	});

	it('a dispute that the bank settled for the Guest is no longer kept; open or won, nothing moves', async () => {
		await dispute(disputed, 9000, 'needs_response');
		await dispute(refused, 1000, 'won');
		await reads('260.00', '0.00');
		await testDb.update(disputes).set({ status: 'under_review' });
		await reads('260.00', '0.00');
		await testDb.update(disputes).set({ status: 'lost' }).where(eq(disputes.amount, 9000));
		await reads('170.00', '90.00');
	});

	it('all of them together: 260,00 - 43,20 - 30,00 - 90,00', async () => {
		await close('otherwise');
		await giveByHand(5000);
		await dispute(disputed, 9000, 'lost');
		await reads('96.80', '163.20');
	});

	it('given by another means and lost to a dispute, on one payment: never below zero, never twice', async () => {
		// The whole 120,00 was owed and given by hand, then the bank took it too: 120,00 came in, no more can leave.
		await testDb
			.update(payments)
			.set({ lastError: 'Refund failed: {"target":12000,"code":"charge_disputed","message":"Charged back."}' })
			.where(eq(payments.reservationId, refused));
		await close('otherwise', refused, 12000);
		await dispute(refused, 12000, 'lost');
		// 50,00 + 90,00 are left, of the two others.
		await reads('140.00', '120.00');
	});
});

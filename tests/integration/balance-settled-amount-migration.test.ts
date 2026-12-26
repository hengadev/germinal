// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { TEST_DATABASE_URL } from '../fixtures/database';

// ---------------------------------------------------------------------------
// Migration test for 0063_balance_settled_amount.
//
// Replays the migrations before it inside an isolated schema of the shared
// test database (same approach as deposit-migration.test.ts), inserts
// Reservations whose Balance was settled without an amount, then asserts that
// the column holds what the terminal took: the Balance, minus what gift cards
// paid at the door.
// ---------------------------------------------------------------------------

const SCHEMA = 'test_migration_0063';
const MIGRATIONS_DIR = path.resolve(process.cwd(), 'drizzle/migrations');

const client = postgres(TEST_DATABASE_URL, { max: 1 });

function splitStatements(sqlText: string): string[] {
	return sqlText
		.split('--> statement-breakpoint')
		.map((statement) => statement.trim())
		.filter((statement) => statement.length > 0);
}

async function applyMigrationFile(fileName: string) {
	const statements = splitStatements(await readFile(path.join(MIGRATIONS_DIR, fileName), 'utf8'));
	for (const raw of statements) {
		const statement = raw
			.replace(/"public"\./g, `"${SCHEMA}".`)
			.replace(
				/pg_type WHERE typname/g,
				'pg_type WHERE typnamespace = current_schema()::regnamespace AND typname'
			);
		await client.unsafe(statement);
	}
}

const EVENT = '22222222-2222-4222-8222-222222222222';
const SEATING = '33333333-3333-4333-8333-333333333333';
const CARD = '44444444-4444-4444-8444-444444444444';
const id = (n: number) => `aaaaaaa0-0000-4000-8000-00000000000${n}`;

async function insertReservation(n: number, balance: number, extra: { settled?: boolean; status?: string } = {}) {
	await client.unsafe(`
		INSERT INTO reservations (id, event_session_id, guest_name, quantity, total_amount, deposit_amount, balance_amount, status, balance_settled_at, access_token, expires_at)
		VALUES ('${id(n)}', '${SEATING}', 'Guest', 2, ${balance}, 0, ${balance}, '${extra.status ?? 'confirmed'}',
			${extra.settled ? 'now()' : 'NULL'}, 'atk-${n}', now())
	`);
}

async function ledger(n: number, amount: number, reason = 'door') {
	await client.unsafe(`
		INSERT INTO gift_card_ledger (gift_card_id, amount, reason, reservation_id)
		VALUES ('${CARD}', ${amount}, '${reason}', '${id(n)}')
	`);
}

beforeAll(async () => {
	await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
	await client.unsafe(`CREATE SCHEMA ${SCHEMA}`);
	await client.unsafe(`SET search_path TO ${SCHEMA}`);

	const journal = JSON.parse(await readFile(path.join(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8'));
	const preMigration = journal.entries
		.filter((entry: { tag: string }) => entry.tag < '0063')
		.map((entry: { tag: string }) => `${entry.tag}.sql`);
	expect(preMigration.length).toBe(63);
	for (const file of preMigration) {
		await applyMigrationFile(file);
	}
});

afterAll(async () => {
	await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
	await client.unsafe(`SET search_path TO public`);
	await client.end({ timeout: 5 });
});

describe('migration 0063 — what was collected of a Balance', () => {
	it('fills in the Balances already settled, less the gift cards used at the door', async () => {
		await client.unsafe(`
			INSERT INTO events (id, title_en, title_fr, start_date, end_date)
			VALUES ('${EVENT}', 'Event', 'Événement', '2026-07-01T00:00:00Z', '2026-07-31T23:59:59Z')
		`);
		const [day] = await client.unsafe(`INSERT INTO event_days (event_id, date) VALUES ('${EVENT}', '2026-07-10') RETURNING id`);
		const [service] = await client.unsafe(`
			INSERT INTO event_services (day_id, kind, default_seating_duration_minutes, price_amount)
			VALUES ('${day.id}', 'dinner', 120, 4500) RETURNING id
		`);
		await client.unsafe(`
			INSERT INTO event_sessions (id, event_id, service_id, start_time, end_time, total_capacity, available_capacity)
			VALUES ('${SEATING}', '${EVENT}', '${service.id}', '2026-07-10T19:00:00Z', '2026-07-10T21:00:00Z', 20, 14)
		`);
		await client.unsafe(`
			INSERT INTO gift_cards (id, code, initial_amount, balance, expires_at)
			VALUES ('${CARD}', 'GERM-TEST-CARD', 50000, 10000, '2099-01-01T00:00:00Z')
		`);

		// Settled on the terminal alone.
		await insertReservation(1, 13000, { settled: true });
		// 35.00 of it paid with a gift card, after a first try credited back.
		await insertReservation(2, 13000, { settled: true });
		await ledger(2, -2000);
		await ledger(2, 2000);
		await ledger(2, -3500);
		await ledger(2, -4000, 'booking');
		// Entirely paid with gift cards, then a smaller party: never below 0.
		await insertReservation(3, 9000, { settled: true });
		await ledger(3, -13000);
		// Not settled, even in part paid with a gift card.
		await insertReservation(4, 13000);
		await ledger(4, -3500);

		await applyMigrationFile('0063_balance_settled_amount.sql');

		const rows = await client`SELECT id, balance_settled_amount AS amount FROM reservations ORDER BY id`;
		expect(rows.map((row) => ({ ...row }))).toEqual([
			{ id: id(1), amount: 13000 },
			{ id: id(2), amount: 9500 },
			{ id: id(3), amount: 0 },
			{ id: id(4), amount: 0 },
		]);
	});

	it('starts at 0 and is never negative', async () => {
		await insertReservation(5, 4500);
		const [row] = await client`SELECT balance_settled_amount AS amount FROM reservations WHERE id = ${id(5)}`;
		expect(row.amount).toBe(0);
		await expect(
			client.unsafe(`UPDATE reservations SET balance_settled_amount = -1 WHERE id = '${id(5)}'`)
		).rejects.toThrow();
	});
});

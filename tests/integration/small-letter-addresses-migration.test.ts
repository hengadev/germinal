// @vitest-environment node
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { TEST_DATABASE_URL } from '../fixtures/database';

// ---------------------------------------------------------------------------
// Migration test for 0067_small_letter_addresses.
//
// Replays the migrations before it inside an isolated schema of the shared test
// database, stores accounts as admins typed them, two of which differ by a
// capital only, then runs the migration twice and reads what it says.
// ---------------------------------------------------------------------------

const SCHEMA = 'test_migration_0067';
const MIGRATIONS_DIR = path.resolve(process.cwd(), 'drizzle/migrations');

/** What Postgres tells the one who runs the statements: the server writes it in its log. */
let said: { severity: string; message: string }[] = [];
const client = postgres(TEST_DATABASE_URL, { max: 1, onnotice: (notice) => said.push(notice as never) });

async function applyMigrationFile(fileName: string) {
	const statements = (await readFile(path.join(MIGRATIONS_DIR, fileName), 'utf8'))
		.split('--> statement-breakpoint')
		.map((statement) => statement.trim())
		.filter((statement) => statement.length > 0);
	for (const raw of statements) {
		await client.unsafe(
			raw
				.replace(/"public"\./g, `"${SCHEMA}".`)
				.replace(/pg_type WHERE typname/g, 'pg_type WHERE typnamespace = current_schema()::regnamespace AND typname')
		);
	}
}

beforeAll(async () => {
	await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
	await client.unsafe(`CREATE SCHEMA ${SCHEMA}`);
	await client.unsafe(`SET search_path TO ${SCHEMA}`);

	const journal = JSON.parse(await readFile(path.join(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8'));
	const before = journal.entries.filter((entry: { tag: string }) => entry.tag < '0067');
	expect(before.length).toBe(67);
	for (const { tag } of before) await applyMigrationFile(`${tag}.sql`);
}, 60_000);

afterAll(async () => {
	await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
	await client.unsafe(`SET search_path TO public`);
	await client.end({ timeout: 5 });
});

const id = (n: number) => `bbbbbbb0-0000-4000-8000-00000000000${n}`;
const LONG_AGO = '2026-01-02T03:04:05.000Z';

async function addresses() {
	const rows = await client`SELECT id, email, updated_at FROM users ORDER BY id`;
	return rows.map(({ email, updated_at }) => ({ email, updatedAt: new Date(updated_at).toISOString() }));
}

describe('migration 0067 — the addresses in small letters', () => {
	it('changes those that belong to one account, leaves the doubles, and names no address', async () => {
		const typed = [
			'Sofiane.Porte@Example.com',
			'  Alma@example.com ',
			'nina@example.com',
			// Two accounts that differ by a capital only.
			'Sam@example.com',
			'sam@example.com',
			// And two by a space.
			'Lou@example.com ',
			'lou@example.com',
		];
		for (const [n, email] of typed.entries()) {
			await client`
				INSERT INTO users (id, email, first_name, last_name, password_hash, role, updated_at)
				VALUES (${id(n)}, ${email}, 'A', 'B', 'x', 'staff', ${LONG_AGO})`;
		}

		const after = [
			'sofiane.porte@example.com',
			'alma@example.com',
			'nina@example.com',
			'Sam@example.com',
			'sam@example.com',
			'Lou@example.com ',
			'lou@example.com',
		];
		// Twice: the second time finds nothing more to change.
		for (const time of ['first', 'second']) {
			said = [];
			await applyMigrationFile('0067_small_letter_addresses.sql');

			const rows = await addresses();
			expect(rows.map(({ email }) => email), time).toEqual(after);
			// The date of the last change counts for the purge of deactivated accounts.
			expect(new Set(rows.map(({ updatedAt }) => updatedAt))).toEqual(new Set([LONG_AGO]));
			const warnings = said.filter(({ severity }) => severity === 'WARNING');
			expect(warnings.map(({ message }) => message)).toEqual([
				'[0067] 2 address(es) belong to several accounts that differ by capitals or spaces only: left as they are',
			]);
			expect(JSON.stringify(said)).not.toContain('@');
		}
	});

	it('says nothing when no two accounts differ by that alone', async () => {
		await client`DELETE FROM users WHERE email IN ('Sam@example.com', 'Lou@example.com ')`;
		said = [];
		await applyMigrationFile('0067_small_letter_addresses.sql');
		expect(said).toEqual([]);
	});
});

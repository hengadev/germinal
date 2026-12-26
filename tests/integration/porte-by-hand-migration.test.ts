// @vitest-environment node
/**
 * Migration 0065: the starting role Porte gets « Check-in à la main », on a
 * database already in use too, unless an Admin has changed the role. Replayed
 * in a schema of its own, like balance-settled-amount-migration.test.ts.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { TEST_DATABASE_URL } from '../fixtures/database';
import { STARTING_STAFF_ROLES } from '../../src/lib/staff/permissions';

const SCHEMA = 'test_migration_0065';
const client = postgres(TEST_DATABASE_URL, { max: 1 });

async function run(file: string, only = '') {
	const text = await readFile(path.resolve(process.cwd(), 'drizzle/migrations', file), 'utf8');
	for (const statement of text.split('--> statement-breakpoint')) {
		if (statement.includes(only)) await client.unsafe(statement);
	}
}

const START = ['tasks', 'guest_list', 'scan_check_in', 'move', 'walk_in'];
const roles = async () =>
	Object.fromEntries((await client`SELECT name, permissions FROM staff_roles`).map((r) => [r.name, r.permissions]));
const migrate = () => run('0065_porte_checks_in_by_hand.sql');

beforeEach(async () => {
	await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
	await client.unsafe(`CREATE SCHEMA ${SCHEMA}`);
	await client.unsafe(`SET search_path TO ${SCHEMA}`);
	await run('0040_drop_event_staff_role_label.sql', 'CREATE TABLE "staff_roles"');
	await run('0041_staff_roles.sql', 'INSERT INTO "staff_roles"');
});

afterAll(async () => {
	await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
	await client.end({ timeout: 5 });
});

describe('migration 0065: Porte lets in by hand', () => {
	it('gives the starting roles their permissions of today', async () => {
		expect((await roles()).Porte).toEqual(START);
		await migrate();
		expect(await roles()).toEqual(Object.fromEntries(STARTING_STAFF_ROLES.map((r) => [r.name, r.permissions])));
	});

	it('knows the role under another name, and with its permissions in another order', async () => {
		await client`UPDATE staff_roles SET name = 'Accueil', permissions = ${[...START].reverse()} WHERE name = 'Porte'`;
		await migrate();
		expect((await roles()).Accueil).toContain('manual_check_in');
	});

	it.each([
		['took a permission away', START.filter((p) => p !== 'walk_in')],
		['added one', [...START, 'contact']],
	])('leaves the role as it is when an Admin %s', async (_what, permissions) => {
		await client`UPDATE staff_roles SET permissions = ${permissions} WHERE name = 'Porte'`;
		await migrate();
		expect((await roles()).Porte).toEqual(permissions);
	});

	it('leaves alone a role that an Admin made, even called Porte or with the same permissions', async () => {
		await client`UPDATE staff_roles SET name = 'Entrée' WHERE name = 'Porte'`;
		await client`INSERT INTO staff_roles (name, permissions) VALUES ('Porte', ${['tasks']}), ('Renfort', ${START})`;
		await migrate();
		expect(await roles()).toMatchObject({ Porte: ['tasks'], Renfort: START });
		expect((await roles())['Entrée']).toContain('manual_check_in');
	});
});

// @vitest-environment node
//
// Issue 020 — Admin/Staff login sessions are stored only as SHA-256 hashes
// of their tokens, and revoked when a password changes, a reset completes or
// an account is deactivated. Real test database; the db module is swapped
// for the fixture's client.
import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { eq, like } from 'drizzle-orm';
import { sessions, users } from '../../src/lib/server/db/schema';
import { getTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isDevelopment: () => true,
}));

vi.mock('../../src/lib/server/db', () => ({
	db: testDb,
	runMigrations: vi.fn(),
	withTimeout: vi.fn(),
	getQueryStats: vi.fn(),
}));

vi.mock('../../src/lib/server/rate-limit', () => ({
	checkRateLimit: vi.fn().mockResolvedValue({ status: 'allowed' }),
	resetLoginRateLimit: vi.fn(),
}));

type Session = typeof import('../../src/lib/server/session');
let store: Session;
let hashPassword: (password: string) => Promise<string>;
let hashResetToken: (token: string) => string;

beforeAll(async () => {
	store = await import('../../src/lib/server/session');
	({ hashPassword } = await import('../../src/lib/server/auth'));
	({ hashResetToken } = await import('../../src/lib/server/utils/password'));
});

const EMAIL_PREFIX = 'login-sessions-test-';

async function cleanUsers() {
	await testDb.delete(users).where(like(users.email, `${EMAIL_PREFIX}%`));
}

beforeEach(cleanUsers);
afterAll(async () => {
	await cleanUsers();
	await closeTestDatabase();
});

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

async function seedUser(role: 'admin' | 'staff', password = 'old-password-123', extra: Partial<typeof users.$inferInsert> = {}) {
	const [user] = await testDb
		.insert(users)
		.values({
			email: `${EMAIL_PREFIX}${role}-${Math.random().toString(36).slice(2, 8)}@example.com`,
			firstName: 'Test',
			lastName: role,
			passwordHash: await hashPassword(password),
			role,
			...extra,
		})
		.returning();
	return user;
}

async function storedSessionIds(userId: string) {
	const rows = await testDb.select({ id: sessions.id }).from(sessions).where(eq(sessions.userId, userId));
	return rows.map((row) => row.id).sort();
}

describe('login session store', () => {
	it('persists only the hash of the token, and looks sessions up by the raw token', async () => {
		const user = await seedUser('admin');
		const { id: token } = await store.createSession(user.id);

		expect(await storedSessionIds(user.id)).toEqual([sha256(token)]);
		expect((await store.validateSession(token))?.id).toBe(user.id);
		// The stored value itself is not a working token.
		expect(await store.validateSession(sha256(token))).toBeNull();
	});

	it('logout deletes the hashed row', async () => {
		const user = await seedUser('staff');
		const { id: token } = await store.createSession(user.id);

		await store.deleteSession(token);

		expect(await storedSessionIds(user.id)).toEqual([]);
		expect(await store.validateSession(token)).toBeNull();
	});

	it('revokes all of a user’s sessions except one, leaving other users alone', async () => {
		const user = await seedUser('admin');
		const other = await seedUser('admin');
		const keep = (await store.createSession(user.id)).id;
		const drop1 = (await store.createSession(user.id)).id;
		const drop2 = (await store.createSession(user.id)).id;
		const otherToken = (await store.createSession(other.id)).id;

		await store.revokeUserSessions(user.id, { except: keep });

		expect(await storedSessionIds(user.id)).toEqual([sha256(keep)]);
		expect(await store.validateSession(drop1)).toBeNull();
		expect(await store.validateSession(drop2)).toBeNull();
		expect((await store.validateSession(otherToken))?.id).toBe(other.id);

		await store.revokeUserSessions(user.id);
		expect(await storedSessionIds(user.id)).toEqual([]);
	});
});

describe('how long a session lasts', () => {
	const DAY = 24 * 60 * 60 * 1000;

	/** A session that ends in `ms`, and how many days it has left at any time. */
	async function sessionEndingIn(ms: number) {
		const user = await seedUser('staff');
		const { id: token } = await store.createSession(user.id);
		const row = eq(sessions.id, sha256(token));
		await testDb.update(sessions).set({ expiresAt: new Date(Date.now() + ms) }).where(row);
		const daysLeft = async () => {
			const [{ expiresAt }] = await testDb.select().from(sessions).where(row);
			return (expiresAt.getTime() - Date.now()) / DAY;
		};
		return { userId: user.id, token, daysLeft };
	}

	it('is 7 days from the last use, not from the sign-in', async () => {
		const { userId, token, daysLeft } = await sessionEndingIn(1 * DAY);

		expect((await store.validateSession(token))?.id).toBe(userId);
		expect(await daysLeft()).toBeCloseTo(7, 1);
	});

	it('is written once an hour at most, and not at each page', async () => {
		const halfAnHour = DAY / 48;
		const { token, daysLeft } = await sessionEndingIn(7 * DAY - halfAnHour);

		await store.validateSession(token);
		expect(await daysLeft()).toBeLessThan(7 - 0.02);
	});

	it('does not start again once the session has ended', async () => {
		const { token, daysLeft } = await sessionEndingIn(-60_000);

		expect(await store.validateSession(token)).toBeNull();
		expect(await daysLeft()).toBeLessThan(0);
	});
});

describe('revocation', () => {
	describe.each([
		['admin', '../../src/routes/(admin)/admin/change-password/+page.server'],
		['staff', '../../src/routes/(staff)/staff/change-password/+page.server'],
	] as const)('« Changer le mot de passe », %s', (role, modulePath) => {
		/** Sends the form of the app, with this current password, as this user or signed out. */
		async function change(currentPassword: string, user: typeof users.$inferSelect | null, session?: string) {
			const { actions } = await import(/* @vite-ignore */ modulePath);
			const form = new FormData();
			form.set('currentPassword', currentPassword);
			form.set('newPassword', 'new-password-456');
			form.set('confirmPassword', 'new-password-456');
			const url = new URL(`http://${role}.localhost/${role}/change-password`);
			return actions.default({
				request: new Request(url, { method: 'POST', body: form }),
				locals: { user: user && { id: user.id, email: user.email, role } },
				cookies: { get: (name: string) => (name === 'session' ? session : undefined) },
				url,
			} as any);
		}

		it('revokes the user’s other sessions and keeps the current one', async () => {
			const user = await seedUser(role);
			const current = (await store.createSession(user.id)).id;
			const stolen = (await store.createSession(user.id)).id;

			expect(await change('old-password-123', user, current)).toMatchObject({ success: true });
			expect((await store.validateSession(current))?.id).toBe(user.id);
			expect(await store.validateSession(stolen)).toBeNull();
		});

		it('refuses a wrong current password, and changes nothing', async () => {
			const user = await seedUser(role);
			const other = (await store.createSession(user.id)).id;

			expect(await change('not-the-one', user)).toMatchObject({
				status: 400,
				data: { problems: { currentPassword: 'Le mot de passe actuel n’est pas le bon.' } },
			});
			const [row] = await testDb.select().from(users).where(eq(users.id, user.id));
			expect(row.passwordHash).toBe(user.passwordHash);
			expect((await store.validateSession(other))?.id).toBe(user.id);
		});

		it('leads to the login page once the session has ended', async () => {
			await expect(change('old-password-123', null)).rejects.toMatchObject({
				status: 303,
				location: `/login?retour=/${role}/change-password&a-refaire=`,
			});
		});
	});

	it.each([
		['Admin', '../../src/routes/(auth)/admin/reset-password/[token]/+page.server', 'admin'],
		['Staff', '../../src/routes/(auth)/staff/reset-password/[token]/+page.server', 'staff'],
	] as const)('completing a %s reset revokes all the user’s sessions', async (_label, modulePath, role) => {
		const token = `reset-${Math.random().toString(36).slice(2)}`;
		const user = await seedUser(role, 'old-password-123', {
			passwordResetToken: hashResetToken(token),
			passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000),
		});
		const a = (await store.createSession(user.id)).id;
		const b = (await store.createSession(user.id)).id;
		const { actions } = await import(/* @vite-ignore */ modulePath);

		const form = new FormData();
		form.set('newPassword', 'brand-new-pass-789');
		form.set('confirmPassword', 'brand-new-pass-789');
		const result = await actions.default({
			request: new Request('http://localhost/reset', { method: 'POST', body: form }),
			params: { token },
			locals: {},
		} as any);

		expect(result).toHaveProperty('success');
		expect(await store.validateSession(a)).toBeNull();
		expect(await store.validateSession(b)).toBeNull();
	});

	async function deactivate(target: typeof users.$inferSelect, caller: typeof users.$inferSelect): Promise<Response> {
		const { POST } = await import(`../../src/routes/api/admin/team/${target.role}/deactivate/+server.ts`);
		const form = new FormData();
		form.set(target.role === 'admin' ? 'adminId' : 'staffId', target.id);
		return POST({
			request: new Request('http://admin.localhost/api', { method: 'POST', body: form }),
			locals: { user: { id: caller.id, email: caller.email, role: 'admin' } },
		} as any);
	}

	it.each(['admin', 'staff'] as const)('deactivating a %s revokes all their sessions', async (role) => {
		const target = await seedUser(role);
		const caller = await seedUser('admin');
		const token = (await store.createSession(target.id)).id;
		const callerToken = (await store.createSession(caller.id)).id;

		expect((await deactivate(target, caller)).status).toBe(200);
		expect(await store.validateSession(token)).toBeNull();
		expect((await store.validateSession(callerToken))?.id).toBe(caller.id);
	});

	it.each(['admin', 'staff'] as const)('a deactivated %s can no longer sign in', async (role) => {
		const target = await seedUser(role);
		await deactivate(target, await seedUser('admin'));
		const { actions } = await import('../../src/routes/(auth)/login/+page.server');

		const form = new FormData();
		form.set('email', target.email);
		form.set('password', 'old-password-123');
		const url = new URL('http://localhost/login');
		const answer = await actions.default({
			request: new Request(url, { method: 'POST', body: form }),
			cookies: { set: vi.fn() },
			locals: { isAdminDomain: true, isStaffDomain: true },
			url,
			getClientAddress: () => '198.51.100.9',
		} as any);

		expect(answer).toMatchObject({ status: 403, data: { deactivated: true } });
		expect(await storedSessionIds(target.id)).toEqual([]);
	});
});

// ---------------------------------------------------------------------------
// Migration: replays every migration before it in an isolated schema.
// ---------------------------------------------------------------------------

describe('0035_hashed_login_sessions migration', () => {
	const SCHEMA = 'test_migration_hashed_login_sessions';
	const MIGRATIONS_DIR = path.resolve(process.cwd(), 'drizzle/migrations');
	const client = postgres(TEST_DATABASE_URL, { max: 1 });

	async function apply(tag: string) {
		const statements = (await readFile(path.join(MIGRATIONS_DIR, `${tag}.sql`), 'utf8'))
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

	afterAll(async () => {
		await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
		await client.end();
	});

	it('runs cleanly on a fresh and on a populated database, dropping raw-token sessions', async () => {
		const journal = JSON.parse(await readFile(path.join(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8'));
		const tags: string[] = journal.entries.map((entry: { tag: string }) => entry.tag);
		const index = tags.indexOf('0035_hashed_login_sessions');
		expect(index).toBeGreaterThan(0);

		for (const populated of [false, true]) {
			await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
			await client.unsafe(`CREATE SCHEMA ${SCHEMA}`);
			await client.unsafe(`SET search_path TO ${SCHEMA}`);
			for (const tag of tags.slice(0, index)) await apply(tag);

			if (populated) {
				await client.unsafe(`
					INSERT INTO users (id, email, first_name, last_name, password_hash, role)
					VALUES ('20202020-2020-4020-8020-202020202001', 'm@example.com', 'M', 'G', 'x', 'admin')`);
				await client.unsafe(`
					INSERT INTO sessions (id, user_id, expires_at)
					VALUES ('raw-token', '20202020-2020-4020-8020-202020202001', now() + interval '1 day')`);
			}

			await apply(tags[index]);

			const [{ count }] = await client.unsafe(`SELECT count(*)::int AS count FROM sessions`);
			expect(count, populated ? 'populated' : 'fresh').toBe(0);
		}
	}, 60_000);
});

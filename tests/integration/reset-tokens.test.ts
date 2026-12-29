// @vitest-environment node
//
// Issue 021 — password reset tokens are stored only as SHA-256 hashes; the
// emailed link still carries the raw token, and opens for someone who is not
// signed in. Real test database.
import { describe, it, expect, beforeEach, beforeAll, afterAll, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import postgres from 'postgres';
import { eq, like } from 'drizzle-orm';
import { users } from '../../src/lib/server/db/schema';
import { isAdminDomain, isStaffDomain } from '../../src/lib/server/hostname';
import { generateResetToken } from '../../src/lib/server/utils/password';
import { getTestDatabase, closeTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const sendStaffPasswordResetEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const sendAdminPasswordResetEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('../../src/lib/server/services/email', () => ({
	sendStaffPasswordResetEmail,
	sendAdminPasswordResetEmail,
	sendStaffInviteEmail: vi.fn(),
	sendAdminInviteEmail: vi.fn(),
}));
vi.mock('../../src/lib/server/rate-limit', () => ({ checkRateLimit: vi.fn() }));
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

const EMAIL_PREFIX = 'reset-tokens-test-';
const admin = { id: '21212121-2121-4121-8121-212121212121', email: `${EMAIL_PREFIX}admin@example.com`, role: 'admin' as const };
const sha256 = (token: string) => createHash('sha256').update(token).digest('hex');

type App = 'staff' | 'admin';
type LinkPage =
	| typeof import('../../src/routes/(auth)/staff/reset-password/[token]/+page.server')
	| typeof import('../../src/routes/(auth)/admin/reset-password/[token]/+page.server');

function form(fields: Record<string, string>): FormData {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	return body;
}

let issueReset: (staffId: string) => Promise<Response>;
let pages: Record<App, LinkPage>;

beforeAll(async () => {
	const { POST } = await import('../../src/routes/api/admin/team/staff/reset-password/+server');
	issueReset = (staffId) =>
		POST({
			request: new Request('http://admin.localhost/api', { method: 'POST', body: form({ staffId }) }),
			locals: { user: admin },
		} as any) as Promise<Response>;
	pages = {
		staff: await import('../../src/routes/(auth)/staff/reset-password/[token]/+page.server'),
		admin: await import('../../src/routes/(auth)/admin/reset-password/[token]/+page.server'),
	};
});

async function cleanUsers() {
	await testDb.delete(users).where(like(users.email, `${EMAIL_PREFIX}%`));
}
beforeEach(async () => {
	vi.clearAllMocks();
	await cleanUsers();
	await seedUser({ ...admin });
});
afterAll(async () => {
	await cleanUsers();
	await closeTestDatabase();
});

async function seedUser(values: Partial<typeof users.$inferInsert> = {}) {
	const [user] = await testDb
		.insert(users)
		.values({
			email: `${EMAIL_PREFIX}${Math.random().toString(36).slice(2, 8)}@example.com`,
			firstName: 'Test',
			lastName: 'Staff',
			passwordHash: 'unused',
			role: 'staff',
			// Long ago: the only link of a new account is its invitation.
			createdAt: new Date('2026-01-05T10:00:00Z'),
			...values,
		})
		.returning();
	return user;
}

async function stored(userId: string) {
	const [row] = await testDb.select().from(users).where(eq(users.id, userId));
	return row;
}

/** What the page gets when its link no longer works by the time the password is sent. */
const REFUSED = { status: 410, data: { expired: true } };

function completeReset(token: string, app: App = 'staff', confirmPassword = 'fresh-password-123') {
	const form = new FormData();
	form.set('newPassword', 'fresh-password-123');
	form.set('confirmPassword', confirmPassword);
	return pages[app].actions.default({
		request: new Request('http://staff.localhost/reset', { method: 'POST', body: form }),
		params: { token },
		locals: {},
	} as any);
}

/**
 * Opens the link as SvelteKit does for someone signed out: the layouts above
 * the page have their say first (a 404, the login page), then the page.
 */
async function openLink(token: string, app: App = 'staff', host = 'germinalstudio.co') {
	const event = {
		url: new URL(`https://${host}/${app}/reset-password/${token}`),
		params: { token },
		locals: { user: null, isAdminDomain: isAdminDomain(host), isStaffDomain: isStaffDomain(host) },
	} as any;
	const folders = ['src/routes', '(auth)', app, 'reset-password', '[token]'];
	for (let depth = 1; depth <= folders.length; depth++) {
		const layout = path.resolve(...folders.slice(0, depth), '+layout.server.ts');
		if (existsSync(layout)) await (await import(/* @vite-ignore */ layout)).load(event);
	}
	return pages[app].load(event);
}

describe('password reset tokens', () => {
	it('issuing a reset stores only the hash; the email carries the raw token', async () => {
		const staff = await seedUser();

		expect((await issueReset(staff.id)).status).toBe(200);

		const rawToken = sendStaffPasswordResetEmail.mock.calls[0][0].resetToken as string;
		const row = await stored(staff.id);
		expect(row.passwordResetToken).toBe(sha256(rawToken));
		expect(row.passwordResetToken).not.toBe(rawToken);
	});

	it('the raw token from the link opens the reset page and completes the reset', async () => {
		const staff = await seedUser();
		await issueReset(staff.id);
		const rawToken = sendStaffPasswordResetEmail.mock.calls[0][0].resetToken as string;

		expect(await openLink(rawToken)).toMatchObject({ valid: true });

		expect(await completeReset(rawToken)).toHaveProperty('success');
		const row = await stored(staff.id);
		expect(row.passwordResetToken).toBeNull();
		expect(row.passwordHash).not.toBe('unused');
	});

	it('a stored hash pasted as the token is rejected', async () => {
		const staff = await seedUser();
		await issueReset(staff.id);
		const storedHash = (await stored(staff.id)).passwordResetToken!;

		expect(await openLink(storedHash)).toMatchObject({ valid: false });
		expect(await completeReset(storedHash)).toMatchObject(REFUSED);
		expect((await stored(staff.id)).passwordHash).toBe('unused');
	});
});

describe.each([
	{ app: 'staff', loginUrl: 'https://staff.germinalstudio.co/login' },
	{ app: 'admin', loginUrl: 'https://admin.germinalstudio.co/login' },
] as const)('the page of a password link, $app', ({ app, loginUrl }) => {
	/** An account of that app, and its link, which works for that many hours more. */
	async function sendLink(hours: number) {
		const token = generateResetToken();
		const user = await seedUser({
			role: app,
			passwordResetToken: sha256(token),
			passwordResetExpires: new Date(Date.now() + hours * 60 * 60 * 1000),
		});
		return { token, user };
	}

	it.each(['staff.germinalstudio.co', 'germinalstudio.co', 'admin.germinalstudio.co'])(
		'opens signed out on %s, and leads to the login of the app',
		async (host) => {
			const { token } = await sendLink(24);

			expect(await openLink(token, app, host)).toMatchObject({ valid: true, loginUrl });
		},
	);

	it('works until a password is chosen, even if a mail filter opened the link first', async () => {
		const { token } = await sendLink(24);
		await openLink(token, app);
		expect(await openLink(token, app)).toMatchObject({ valid: true });

		expect(await completeReset(token, app)).toHaveProperty('success');
		expect(await openLink(token, app)).toMatchObject({ valid: false, loginUrl });
	});

	it('refuses two different passwords, and the link still works', async () => {
		const { token, user } = await sendLink(24);

		expect(await completeReset(token, app, 'fresh-pasword-123')).toMatchObject({
			status: 400,
			data: { problems: { confirmPassword: 'Les deux mots de passe sont différents.' } },
		});
		expect((await stored(user.id)).passwordHash).toBe('unused');
		expect(await openLink(token, app)).toMatchObject({ valid: true });
	});

	it('says when the link is too old, and leaves the password as it was', async () => {
		const { token, user } = await sendLink(-1);

		expect(await openLink(token, app)).toMatchObject({ valid: false, loginUrl });
		expect(await completeReset(token, app)).toMatchObject(REFUSED);
		expect((await stored(user.id)).passwordHash).toBe('unused');
	});
});

describe('an admin sends another admin a new link', () => {
	const locals = { user: admin };
	const TOO_OLD = { passwordResetToken: sha256('older-link'), passwordResetExpires: new Date(Date.now() - 60 * 60 * 1000) };

	async function sendNewLink(adminId: string): Promise<Response> {
		const { POST } = await import('../../src/routes/api/admin/team/admin/reset-password/+server');
		const request = new Request('http://admin.localhost/api', { method: 'POST', body: form({ adminId }) });
		return POST({ request, locals } as any) as Promise<Response>;
	}

	/** The row of an admin in the list, as the Équipe page receives it. */
	async function listed(adminId: string) {
		const { GET } = await import('../../src/routes/api/admin/team/admin/+server');
		const admins = await (await (GET({ locals } as any) as Promise<Response>)).json();
		return admins.find(({ id }: { id: string }) => id === adminId);
	}

	it('the email carries it, the older link no longer works, and the password stays the same', async () => {
		const noe = await seedUser({ role: 'admin', ...TOO_OLD, passwordResetExpires: new Date(Date.now() + 60 * 60 * 1000) });
		expect(await openLink('older-link', 'admin')).toMatchObject({ valid: true });

		const answer = await sendNewLink(noe.id);
		expect(answer.status).toBe(200);
		expect((await answer.json()).success).toBe(`Un email est parti à ${noe.email}`);

		const { email, resetToken } = sendAdminPasswordResetEmail.mock.calls[0][0];
		expect(email).toBe(noe.email);
		expect(await openLink(resetToken, 'admin')).toMatchObject({ valid: true });
		expect(await openLink('older-link', 'admin')).toMatchObject({ valid: false });
		expect((await stored(noe.id)).passwordHash).toBe('unused');
	});

	it('the list never gives the link', async () => {
		const noe = await seedUser({ role: 'admin', ...TOO_OLD });
		await sendNewLink(noe.id);
		const { resetToken } = sendAdminPasswordResetEmail.mock.calls[0][0];
		const shown = await listed(noe.id);
		expect(shown.email).toBe(noe.email);
		for (const secret of [resetToken, sha256(resetToken)]) expect(JSON.stringify(shown)).not.toContain(secret);
	});

	it('refuses the account of a staff member, and sends nothing', async () => {
		const staff = await seedUser();

		expect((await sendNewLink(staff.id)).status).toBe(404);
		expect(sendAdminPasswordResetEmail).not.toHaveBeenCalled();
		expect((await stored(staff.id)).passwordResetToken).toBeNull();
	});

	it('says so when the email could not leave', async () => {
		const noe = await seedUser({ role: 'admin' });
		sendAdminPasswordResetEmail.mockRejectedValueOnce(new Error('no queue'));

		const answer = await sendNewLink(noe.id);
		expect(answer.status).toBe(500);
		expect((await answer.json()).error).toBe('Le lien n’a pas pu être envoyé. Réessayez.');
	});
});

describe('0036_hashed_reset_tokens migration', () => {
	const SCHEMA = 'test_migration_hashed_reset_tokens';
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

	it('clears raw reset tokens and leaves the rest of the user untouched', async () => {
		const journal = JSON.parse(await readFile(path.join(MIGRATIONS_DIR, 'meta/_journal.json'), 'utf8'));
		const tags: string[] = journal.entries.map((entry: { tag: string }) => entry.tag);
		const index = tags.indexOf('0036_hashed_reset_tokens');
		expect(index).toBeGreaterThan(0);

		await client.unsafe(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
		await client.unsafe(`CREATE SCHEMA ${SCHEMA}`);
		await client.unsafe(`SET search_path TO ${SCHEMA}`);
		for (const tag of tags.slice(0, index)) await apply(tag);
		await client.unsafe(`
			INSERT INTO users (email, first_name, last_name, password_hash, role, password_reset_token, password_reset_expires)
			VALUES ('r@example.com', 'R', 'T', 'kept-hash', 'staff', 'raw-token', now() + interval '1 day')`);

		await apply(tags[index]);

		const [row] = await client.unsafe(
			`SELECT password_hash, password_reset_token, password_reset_expires FROM users WHERE email = 'r@example.com'`
		);
		expect(row).toEqual({ password_hash: 'kept-hash', password_reset_token: null, password_reset_expires: null });
	}, 60_000);
});

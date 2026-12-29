// @vitest-environment node
//
// Signed out, « Retour » shows nothing: the layouts of Admin and Staff leave a cookie that a
// script can read, and /logout removes it. Real test database; the db module is swapped for the
// fixture's client.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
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

const EMAIL_PREFIX = 'signed-out-back-test-';
const cleanUsers = () => testDb.delete(users).where(like(users.email, `${EMAIL_PREFIX}%`));

let createSession: typeof import('../../src/lib/server/session').createSession;
let user: typeof users.$inferSelect;

beforeAll(async () => {
	({ createSession } = await import('../../src/lib/server/session'));
	await cleanUsers();
	[user] = await testDb
		.insert(users)
		.values({ email: `${EMAIL_PREFIX}admin@example.com`, firstName: 'Ines', lastName: 'Test', passwordHash: 'x', role: 'admin' })
		.returning();
});

afterAll(async () => {
	await cleanUsers();
	await closeTestDatabase();
});

/** The cookies of a browser, and what an answer changes in them. */
function jar(initial: Record<string, string> = {}) {
	return {
		get: (name: string) => initial[name],
		set: vi.fn(),
		delete: vi.fn(),
	};
}

const storedSessions = () => testDb.select().from(sessions).where(eq(sessions.userId, user.id));

describe.each([
	['admin.germinalstudio.co', 'session', 'signed_in', '.germinalstudio.co'],
	['staff.germinalstudio.co', 'session', 'signed_in', '.germinalstudio.co'],
	['germinalstudio.co', 'session', 'signed_in', '.germinalstudio.co'],
	['staff-staging.germinalstudio.co', 'session_staging', 'signed_in_staging', '.germinalstudio.co'],
	['127.0.0.1', 'session', 'signed_in', undefined],
])('the answer of /logout on %s', (hostname, sessionCookie, markCookie, domain) => {
	it('ends the session, removes both cookies, and empties nothing that would make it wait', async () => {
		const { POST } = await import('../../src/routes/(auth)/logout/+server');
		const { id } = await createSession(user.id);
		const cookies = jar({ [sessionCookie]: id });
		const setHeaders = vi.fn();

		const answer = await Promise.resolve(POST({ cookies, url: new URL(`https://${hostname}/logout`), setHeaders } as never)).catch(
			(thrown) => thrown
		);

		expect(answer).toMatchObject({ status: 302, location: '/login' });
		expect(await storedSessions()).toEqual([]);
		expect(cookies.delete.mock.calls).toEqual([
			[sessionCookie, { path: '/', domain }],
			[markCookie, { path: '/', domain }],
		]);
		// No `Clear-Site-Data`, and the public site keeps all that it has.
		expect(setHeaders).not.toHaveBeenCalled();
	});
});

describe.each([
	['Admin', '../../src/routes/(admin)/+layout.server', 'admin.germinalstudio.co', 'signed_in'],
	['Staff', '../../src/routes/(staff)/+layout.server', 'staff-staging.germinalstudio.co', 'signed_in_staging'],
])('a page of the %s app', (_app, modulePath, hostname, markCookie) => {
	async function open(cookies: ReturnType<typeof jar>, address = `https://${hostname}/`) {
		const { load } = await import(/* @vite-ignore */ modulePath);
		return load({
			locals: { user, isAdminDomain: true, isStaffDomain: true },
			url: new URL(address),
			cookies,
			setHeaders: vi.fn(),
			isDataRequest: true,
		});
	}

	it('leaves the cookie that a script reads, and names it', async () => {
		const cookies = jar();

		expect(await open(cookies)).toMatchObject({ signedInMark: `${markCookie}=${user.id}` });
		expect(cookies.set).toHaveBeenCalledExactlyOnceWith(
			markCookie,
			user.id,
			expect.objectContaining({ path: '/', domain: '.germinalstudio.co', httpOnly: false, secure: true })
		);
	});

	it('leaves one that a script also finds on a page sent over http, on a developer’s machine', async () => {
		const cookies = jar();
		await open(cookies, 'http://127.0.0.1/');

		expect(cookies.set).toHaveBeenCalledExactlyOnceWith('signed_in', user.id, expect.objectContaining({ secure: false }));
	});

	it('does not send it again once the browser has it', async () => {
		const cookies = jar({ [markCookie]: user.id });
		await open(cookies);

		expect(cookies.set).not.toHaveBeenCalled();
	});
});

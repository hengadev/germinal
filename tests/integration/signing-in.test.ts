// @vitest-environment node
/**
 * The login of the two apps on a real database: an address whatever its capitals, before and
 * after migration 0067, and « Mot de passe oublié ? » which finds the same account.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { isRedirect } from '@sveltejs/kit';
import { eq, like, sql } from 'drizzle-orm';
import { users } from '../../src/lib/server/db/schema';
import { FakeRedis } from '../unit/helpers/fake-redis';
import { closeTestDatabase, getTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const mail = vi.hoisted(() => ({
	sendStaffInviteEmail: vi.fn(),
	sendAdminInviteEmail: vi.fn(),
	sendStaffPasswordResetEmail: vi.fn(),
	sendAdminPasswordResetEmail: vi.fn(),
}));
vi.mock('../../src/lib/server/services/email', () => mail);
// The limit is the real one, counted in memory.
vi.mock('ioredis', async () => ({ default: (await import('../unit/helpers/fake-redis')).FakeRedis }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	config: { rateLimit: {} },
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));

const PREFIX = 'signing-in-test-';
/** As an admin may have typed it: `name` keeps its capitals. */
const at = (name: string) => `${PREFIX}${name}@example.com`;
const PASSWORD = 'the-right-password';
const OTHER = 'another-password';

let hash: (password: string) => Promise<string>;

const clean = () => testDb.delete(users).where(like(users.email, `%${PREFIX}%`));
beforeAll(async () => {
	({ hashPassword: hash } = await import('../../src/lib/server/auth'));
});
beforeEach(async () => {
	vi.clearAllMocks();
	FakeRedis.instance?.store.clear();
	FakeRedis.instance?.ttls.clear();
	await clean();
});
afterAll(async () => {
	await clean();
	await closeTestDatabase();
});

async function seed(email: string, values: Partial<typeof users.$inferInsert> = {}, password = PASSWORD) {
	const [user] = await testDb
		.insert(users)
		.values({ email, firstName: 'Nora', lastName: 'Lindqvist', passwordHash: await hash(password), role: 'staff', ...values })
		.returning();
	return user;
}

/** Signs in, and says whose session was opened and where the browser is sent. */
async function signIn(email: string, password = PASSWORD, loginPage = '/login') {
	const { actions } = await import('../../src/routes/(auth)/login/+page.server');
	const { validateSession } = await import('../../src/lib/server/session');
	const body = new FormData();
	body.set('email', email);
	body.set('password', password);
	const url = new URL(loginPage, 'http://localhost');
	const set = vi.fn();
	try {
		const refused = (await actions.default({
			request: new Request(url, { method: 'POST', body }),
			cookies: { set },
			locals: { isAdminDomain: true, isStaffDomain: true },
			url,
			getClientAddress: () => '198.51.100.9',
		} as any)) as { status: number; data: Record<string, unknown> };
		return { ...refused, userId: null, to: null };
	} catch (thrown) {
		if (!isRedirect(thrown)) throw thrown;
		const session = await validateSession(set.mock.calls[0][1]);
		return { status: thrown.status as number, data: null, userId: session?.id ?? null, to: thrown.location };
	}
}

/** What migration 0067 does, on these rows of the test. */
const putInSmallLetters = () =>
	testDb.execute(sql`UPDATE users SET email = lower(btrim(email)) WHERE email LIKE ${`%${PREFIX}%`}`);

const WRONG = { status: 400, data: { error: 'Email ou mot de passe incorrect.' }, userId: null };

describe('an address with capitals or spaces', () => {
	// The new code runs before its migration is over, and after it.
	it.each(['before', 'after'] as const)('signs in %s the addresses are put in small letters', async (when) => {
		const sofiane = await seed(at('Sofiane.Porte'));
		const alma = await seed(at('alma'));
		if (when === 'after') await putInSmallLetters();

		for (const typed of [at('Sofiane.Porte'), at('sofiane.porte'), `  ${at('SOFIANE.PORTE')} `]) {
			expect((await signIn(typed)).userId, typed).toBe(sofiane.id);
		}
		for (const typed of [at('alma'), at('Alma'), `${at('alma')} `]) {
			expect((await signIn(typed)).userId, typed).toBe(alma.id);
		}
		expect(await signIn(at('Alma'), 'not-the-one')).toMatchObject(WRONG);
		expect(await signIn(at('nobody'))).toMatchObject(WRONG);
	});

	it('leads to the page asked for before', async () => {
		await seed(at('Nora'), { role: 'admin' });
		expect((await signIn(at('nora'), PASSWORD, '/login?retour=/admin/reservations')).to).toBe('/admin/reservations');
		expect((await signIn(at('NORA'), PASSWORD, '/login?retour=/staff/taches')).to).toBe('/staff/taches');
	});

	it('says that an account is deactivated, and only after its password', async () => {
		await seed(at('Nora'), { role: 'user', formerRole: 'staff', deactivatedAt: new Date() });
		expect(await signIn(at('nora'))).toMatchObject({
			status: 403,
			data: { error: 'Ce compte est désactivé. Adressez-vous à un administrateur.' },
		});
		expect(await signIn(at('nora'), 'not-the-one')).toMatchObject(WRONG);
	});
});

describe('two accounts that differ by a capital only, left as they are', () => {
	it('each signs in with its address as it is stored', async () => {
		const small = await seed(at('sam'), { createdAt: new Date('2025-01-01') });
		const capital = await seed(at('Sam'), {}, OTHER);

		expect((await signIn(at('sam'))).userId).toBe(small.id);
		expect((await signIn(at('Sam'), OTHER)).userId).toBe(capital.id);
		// Typed as neither is stored: the oldest, and one password only is checked.
		expect((await signIn(at('SAM'))).userId).toBe(small.id);
		expect(await signIn(at('SAM'), OTHER)).toMatchObject(WRONG);
	});

	it('goes to the one that still opens an app, when the other is deactivated', async () => {
		await seed(at('sam'), { role: 'user', formerRole: 'staff', deactivatedAt: new Date() });
		const working = await seed(at('Sam'), {}, OTHER);

		expect((await signIn(at('sam'), OTHER)).userId).toBe(working.id);
	});

	it.each(['sam', 'Sam'])('gets its own link when its password is forgotten: %s', async (name) => {
		await seed(at('sam'));
		await seed(at('Sam'));
		const { sendForgottenLink } = await import('../../src/lib/server/services/team-accounts');

		await sendForgottenLink(at(name), 'staff');

		expect(mail.sendStaffPasswordResetEmail).toHaveBeenCalledExactlyOnceWith({ email: at(name), resetToken: expect.any(String) });
		const [{ passwordResetToken }] = await testDb.select().from(users).where(eq(users.email, at(name)));
		expect(passwordResetToken).not.toBeNull();
	});

	it('finds an account stored with a capital when its password is forgotten', async () => {
		await seed(at('Nora'));
		const { sendForgottenLink } = await import('../../src/lib/server/services/team-accounts');

		await sendForgottenLink(` ${at('nora')}`, 'staff');

		expect(mail.sendStaffPasswordResetEmail).toHaveBeenCalledOnce();
	});
});

describe('past five attempts', () => {
	/** How long the login page says is left, asked as it asks. */
	async function wait() {
		const { GET } = await import('../../src/routes/(auth)/login/wait/+server');
		const response: Response = await GET({ locals: { isAdminDomain: true }, getClientAddress: () => '198.51.100.9' } as any);
		expect(response.headers.get('cache-control')).toBe('no-store');
		return (await response.json()).seconds as number;
	}

	it('refuses the sixth, right password or not, and says how many minutes are left', async () => {
		const nora = await seed(at('nora'));
		for (let attempt = 1; attempt <= 5; attempt++) {
			expect(await wait(), `before attempt ${attempt}`).toBe(0);
			expect(await signIn(at('nora'), 'not-the-one')).toMatchObject(WRONG);
		}
		expect(await wait()).toBe(900);

		expect(await signIn(at('nora'))).toMatchObject({
			status: 429,
			userId: null,
			data: { error: 'Trop de tentatives. Réessayez dans 15 minutes.', retryAfterSeconds: 900 },
		});
		// Ten minutes and a half later.
		FakeRedis.instance!.ttls.set('ratelimit:login:198.51.100.9', 270);
		expect(await wait()).toBe(270);
		expect(await signIn(at('nora'))).toMatchObject({ data: { error: 'Trop de tentatives. Réessayez dans 5 minutes.' } });
		FakeRedis.instance!.ttls.set('ratelimit:login:198.51.100.9', 12);
		expect(await signIn(at('nora'))).toMatchObject({ data: { error: 'Trop de tentatives. Réessayez dans 1 minute.' } });

		// The wait is over: Redis forgets the count.
		FakeRedis.instance!.store.clear();
		expect(await wait()).toBe(0);
		expect((await signIn(at('nora'))).userId).toBe(nora.id);
	});

	it('gives the wait to the page that is loaded again', async () => {
		for (let attempt = 1; attempt <= 6; attempt++) await signIn(at('nobody'), 'not-the-one');
		const { load } = await import('../../src/routes/(auth)/login/+page.server');

		const loaded = await load({
			locals: { isAdminDomain: true, isStaffDomain: true, user: null },
			url: new URL('http://localhost/login'),
			cookies: { get: vi.fn() },
			getClientAddress: () => '198.51.100.9',
		} as any);

		expect(loaded).toMatchObject({ wait: 900 });
	});

	it('leaves the button free when the count cannot be read', async () => {
		FakeRedis.instance!.unavailable = true;
		expect(await wait()).toBe(0);
		FakeRedis.instance!.unavailable = false;
	});
});

describe('« Espace Admin », in the menu of the Staff app', () => {
	it.each([
		['admin', 'staff.germinalstudio.co', 'https://admin.germinalstudio.co/admin'],
		['admin', 'staff-staging.germinalstudio.co', 'https://admin-staging.germinalstudio.co/admin'],
		['admin', 'localhost', '/admin'],
		['staff', 'staff.germinalstudio.co', null],
	] as const)('for an %s at %s: %s', async (role, host, adminUrl) => {
		const user = await seed(at('nora'), { role });
		const { load } = await import('../../src/routes/(staff)/+layout.server');

		const loaded = await load({
			locals: { isStaffDomain: true, user: { id: user.id, email: user.email, firstName: user.firstName, role } },
			url: new URL(`https://${host}/staff`),
			cookies: { get: vi.fn(), set: vi.fn() },
			setHeaders: vi.fn(),
			isDataRequest: false,
		} as any);

		expect(loaded).toMatchObject({ adminUrl });
	});
});

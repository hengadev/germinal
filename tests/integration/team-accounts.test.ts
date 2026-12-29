// @vitest-environment node
/**
 * The way into the two apps, on a real database: the routes of Équipe > Staff and Équipe > Admin,
 * and « Mot de passe oublié ? ». First what must stay closed: a deactivated account has no way in,
 * nobody gives themselves a right, and a link works once.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { asc, eq, like, sql } from 'drizzle-orm';
import { auditLog, eventDays, events, eventServices, eventStaff, sessions, staffRoles, users } from '../../src/lib/server/db/schema';
import { addDays, dayOf, wallClockToInstant } from '../../src/lib/utils/event-time';
import { closeTestDatabase, getTestDatabase, TEST_DATABASE_URL } from '../fixtures/database';

const testDb = getTestDatabase();

const mail = vi.hoisted(() => ({
	sendStaffInviteEmail: vi.fn(),
	sendAdminInviteEmail: vi.fn(),
	sendStaffPasswordResetEmail: vi.fn(),
	sendAdminPasswordResetEmail: vi.fn(),
	sendAddressChangedEmails: vi.fn(),
}));
const checkRateLimit = vi.hoisted(() => vi.fn());
const log = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }));
vi.mock('../../src/lib/server/services/email', () => mail);
vi.mock('../../src/lib/server/rate-limit', () => ({ checkRateLimit, resetLoginRateLimit: vi.fn() }));
vi.mock('../../src/lib/server/logger', () => ({ logger: log, jobLogger: log }));
vi.mock('../../src/lib/server/env', () => ({
	env: { DATABASE_URL: TEST_DATABASE_URL, USE_MOCK_DATA: false },
	isDevelopment: () => true,
}));
vi.mock('../../src/lib/server/db', () => ({ db: testDb, runMigrations: vi.fn() }));

type User = typeof users.$inferSelect;
type List = 'staff' | 'admin';
type Action = 'create' | 'edit' | 'deactivate' | 'reactivate' | 'reset-password';

const PREFIX = 'team-accounts-test-';
const at = (name: string) => `${PREFIX}${name}@example.com`;
const HOUR = 60 * 60 * 1000;
const PASSWORD = 'old-password-123';

const { readJournal } = await import('../../src/lib/server/services/journal');
const { sentenceText } = await import('../../src/lib/utils/journal');

let auth: typeof import('../../src/lib/server/auth');
let store: typeof import('../../src/lib/server/session');
let hash: string;
let boss: User;

const clean = () => testDb.delete(users).where(like(users.email, `${PREFIX}%`));

beforeAll(async () => {
	auth = await import('../../src/lib/server/auth');
	store = await import('../../src/lib/server/session');
	hash = await auth.hashPassword(PASSWORD);
});
beforeEach(async () => {
	vi.clearAllMocks();
	for (const send of Object.values(mail)) send.mockResolvedValue(undefined);
	checkRateLimit.mockResolvedValue({ status: 'allowed' });
	await clean();
	boss = await seed('boss', { role: 'admin', lastName: 'Zeller' });
});
afterEach(() => void vi.useRealTimers());
afterAll(async () => {
	await clean();
	await closeTestDatabase();
});

/** Someone who chose their password long ago. */
async function seed(name: string, values: Partial<typeof users.$inferInsert> = {}): Promise<User> {
	const [user] = await testDb
		.insert(users)
		.values({
			email: at(name),
			firstName: 'Nora',
			lastName: 'Lindqvist',
			passwordHash: hash,
			role: 'staff',
			createdAt: new Date(Date.now() - 90 * 24 * HOUR),
			...values,
		})
		.returning();
	return user;
}

const read = async (id: string) => (await testDb.select().from(users).where(eq(users.id, id)))[0];
const byEmail = async (email: string) => (await testDb.select().from(users).where(eq(users.email, email)))[0];
const everyone = async () => (await testDb.select().from(users).where(like(users.email, `${PREFIX}%`))).length;

/** Calls a route as this person, or signed out. */
async function ask(list: List, action: Action, fields: Record<string, string>, as: User | null = boss) {
	const folder = action === 'create' || action === 'edit' ? list : `${list}/${action}`;
	const route = await import(/* @vite-ignore */ `../../src/routes/api/admin/team/${folder}/+server.ts`);
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const handler = action === 'edit' ? route.PATCH : route.POST;
	const response: Response = await handler({
		request: new Request('http://admin.localhost/api', { method: 'POST', body }),
		// What the session held when the request came in.
		locals: { user: as && { id: as.id, email: as.email, role: as.role } },
	});
	return { status: response.status, said: await response.json() };
}
const about = (list: List, user: User) => ({ [`${list}Id`]: user.id });
const nina = (changes: Record<string, string> = {}) => ({ firstName: 'Nina', lastName: 'Essai', email: at('nina'), phone: '', ...changes });

async function listed(list: List) {
	const { GET } = await import(`../../src/routes/api/admin/team/${list}/+server.ts`);
	const rows = await (await GET({ locals: { user: boss } })).json();
	return rows.filter(({ email }: User) => email.startsWith(PREFIX));
}
const row = async (list: List, id: string) => (await listed(list)).find((account: User) => account.id === id);

/** The token in the last message sent by this function. */
const tokenIn = (send: ReturnType<typeof vi.fn>): string => send.mock.lastCall![0].resetToken;
const linkWorks = async (token: string) => {
	const { load } = await import('../../src/routes/(auth)/staff/reset-password/[token]/+page.server');
	return (await load({ params: { token }, url: new URL('http://staff.localhost/'), locals: {} } as any)) as unknown as { valid: boolean; lasts?: string };
};
async function choose(token: string, password = 'brand-new-pass-789') {
	const { actions } = await import('../../src/routes/(auth)/staff/reset-password/[token]/+page.server');
	const body = new FormData();
	body.set('newPassword', password);
	body.set('confirmPassword', password);
	return actions.default({ request: new Request('http://staff.localhost/', { method: 'POST', body }), params: { token }, locals: {} } as any);
}
async function signIn(email: string, password = PASSWORD) {
	const { actions } = await import('../../src/routes/(auth)/login/+page.server');
	const body = new FormData();
	body.set('email', email);
	body.set('password', password);
	const url = new URL('http://localhost/login');
	try {
		return (await actions.default({
			request: new Request(url, { method: 'POST', body }),
			cookies: { set: vi.fn() },
			locals: { isAdminDomain: true, isStaffDomain: true },
			url,
			getClientAddress: () => '198.51.100.9',
		} as any)) as { status: number };
	} catch (redirect) {
		return redirect as { status: number };
	}
}

const HOSTS = { admin: 'admin.germinalstudio.co', staff: 'staff.germinalstudio.co', public: 'germinalstudio.co' };
async function forget(email: string, app: keyof typeof HOSTS = 'staff') {
	const { actions } = await import('../../src/routes/(auth)/forgot-password/+page.server');
	const body = new FormData();
	body.set('email', email);
	const setHeaders = vi.fn();
	const cookies = { set: vi.fn(), delete: vi.fn(), get: vi.fn() };
	const answer = await actions.default({
		request: new Request(`https://${HOSTS[app]}/forgot-password`, { method: 'POST', body }),
		locals: { isAdminDomain: app === 'admin', isStaffDomain: app === 'staff' },
		getClientAddress: () => '198.51.100.9',
		setHeaders,
		cookies,
	} as any);
	return { answer, headers: [setHeaders, cookies.set, cookies.delete].flatMap((said) => said.mock.calls) };
}
const messagesSent = () => Object.values(mail).reduce((sum, send) => sum + send.mock.calls.length, 0);
/** Long enough for what is done after an answer. */
const afterwards = () => new Promise((done) => setTimeout(done, 1400));

describe('a deactivated account', () => {
	it.each(['staff', 'admin'] as const)('has no way in: sessions, password, old links, forgotten password (%s)', async (list) => {
		const nora = await seed('nora', { role: list });
		const session = (await store.createSession(nora.id)).id;
		await ask(list, 'reset-password', about(list, nora));
		const oldLink = tokenIn(list === 'admin' ? mail.sendAdminPasswordResetEmail : mail.sendStaffPasswordResetEmail);
		expect(await linkWorks(oldLink)).toMatchObject({ valid: true });

		expect((await ask(list, 'deactivate', about(list, nora))).status).toBe(200);

		expect(await store.validateSession(session)).toBeNull();
		expect(await signIn(nora.email)).toMatchObject({ status: 403 });
		expect(await linkWorks(oldLink)).toEqual(expect.objectContaining({ valid: false }));
		expect(await choose(oldLink)).toMatchObject({ status: 410 });
		vi.clearAllMocks();
		await forget(nora.email, list);
		await afterwards();
		expect(messagesSent()).toBe(0);
		expect(await read(nora.id)).toMatchObject({ role: 'user', formerRole: list, passwordHash: hash, passwordResetToken: null });
	});

	it('cannot use a link that was still stored when accounts were deactivated without closing it', async () => {
		const { hashResetToken } = await import('../../src/lib/server/utils/password');
		await seed('nora', { role: 'user', passwordResetToken: hashResetToken('a-link'), passwordResetExpires: new Date(Date.now() + HOUR) });
		expect(await linkWorks('a-link')).toMatchObject({ valid: false });
		expect(await choose('a-link')).toMatchObject({ status: 410 });
	});

	it.each(['staff', 'admin'] as const)('gets no new link and no correction from the list of %s', async (list) => {
		const nora = await seed('nora', { role: 'user', formerRole: list });
		expect((await ask(list, 'reset-password', about(list, nora))).status).toBe(404);
		expect((await ask(list, 'edit', { ...about(list, nora), ...nina() })).status).toBe(404);
		expect(messagesSent()).toBe(0);
		expect((await read(nora.id)).email).toBe(nora.email);
	});
});

describe('who may', () => {
	const ACTIONS: Action[] = ['create', 'edit', 'deactivate', 'reactivate', 'reset-password'];

	it.each(ACTIONS.flatMap((action) => [['staff', action] as const, ['admin', action] as const]))(
		'only an Admin: %s, %s',
		async (list, action) => {
			const staff = await seed('me');
			const target = await seed('nora', { role: action === 'reactivate' ? 'user' : list, formerRole: action === 'reactivate' ? list : null });
			const fields = { ...about(list, target), ...nina() };
			await expect(ask(list, action, fields, null)).rejects.toMatchObject({ status: 401 });
			await expect(ask(list, action, fields, staff)).rejects.toMatchObject({ status: 403 });

			// Deactivated after the request came in: the session said Admin, the account no longer does.
			const gone = await seed('gone', { role: 'user', formerRole: 'admin' });
			expect((await ask(list, action, fields, { ...gone, role: 'admin' })).status).toBe(403);

			expect(await read(target.id)).toEqual(target);
			expect(await everyone()).toBe(4);
			expect(messagesSent()).toBe(0);
		}
	);

	it('gives nobody a right that the form asks for', async () => {
		const nora = await seed('nora');
		await ask('staff', 'edit', { ...about('staff', nora), ...nina(), role: 'admin', formerRole: 'admin', passwordHash: 'x' });
		expect(await read(nora.id)).toMatchObject({ role: 'staff', formerRole: null, passwordHash: hash });

		await ask('staff', 'create', nina({ email: at('zoe'), role: 'admin' }));
		expect((await byEmail(at('zoe'))).role).toBe('staff');
	});

	it('acts on the accounts of its own list only', async () => {
		const nora = await seed('nora');
		for (const action of ['edit', 'deactivate', 'reset-password'] as const) {
			expect((await ask('admin', action, { ...about('admin', nora), ...nina() })).status, action).toBe(404);
		}
		expect((await ask('staff', 'deactivate', { staffId: 'not-an-id' })).status).toBe(404);
		expect(await read(nora.id)).toEqual(nora);
	});
});

describe('the Admins that are left', () => {
	/** Every other Admin of the database steps aside: these tests count them. */
	const others = async (work: () => Promise<void>) => {
		const kept: User[] = (await testDb.select().from(users).where(eq(users.role, 'admin'))).filter(({ email }) => !email.startsWith(PREFIX));
		for (const { id } of kept) await testDb.update(users).set({ role: 'staff' }).where(eq(users.id, id));
		try {
			await work();
		} finally {
			for (const { id } of kept) await testDb.update(users).set({ role: 'admin' }).where(eq(users.id, id));
		}
	};

	it('nobody deactivates their own account', async () => {
		await seed('other', { role: 'admin' });
		const { status, said } = await ask('admin', 'deactivate', about('admin', boss));
		expect([status, said.error]).toEqual([400, 'Vous ne pouvez pas désactiver votre propre compte.']);
		expect((await read(boss.id)).role).toBe('admin');
	});

	it('two who deactivate each other at the same moment: one stays', () =>
		others(async () => {
			for (let i = 0; i < 5; i++) {
				const [a, b] = [await seed(`a${i}`, { role: 'admin' }), await seed(`b${i}`, { role: 'admin' })];
				await testDb.update(users).set({ role: 'user' }).where(eq(users.id, boss.id));

				const answers = await Promise.all([ask('admin', 'deactivate', about('admin', b), a), ask('admin', 'deactivate', about('admin', a), b)]);

				expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
				expect(answers.find(({ status }) => status === 409)!.said.error).toBe('C’est le dernier compte admin : il ne peut pas être désactivé.');
				expect([(await read(a.id)).role, (await read(b.id)).role].sort()).toEqual(['admin', 'user']);
				await testDb.delete(users).where(eq(users.role, 'admin'));
			}
		}));
});

describe('coming back', () => {
	it.each(['staff', 'admin'] as const)('gives a %s the role they had, and their password, signed out everywhere', async (list) => {
		const nora = await seed('nora', { role: list });
		await ask(list, 'deactivate', about(list, nora));
		// A sign-in that was under way when the account was deactivated.
		const { id: late } = await store.createSession(nora.id);
		expect(await row(list, nora.id)).toMatchObject({ deactivatedAt: expect.any(String), formerRole: list });

		expect((await ask(list, 'reactivate', about(list, nora))).status).toBe(200);

		expect(await store.validateSession(late)).toBeNull();
		expect(await testDb.select().from(sessions).where(eq(sessions.userId, nora.id))).toEqual([]);
		expect(await read(nora.id)).toMatchObject({ role: list, formerRole: null, deactivatedAt: null, passwordHash: hash });
		expect(await signIn(nora.email)).toMatchObject({ status: 302 });
		expect(await row(list, nora.id)).toMatchObject({ deactivatedAt: null, invitation: null });
	});

	it('as Staff, never as Admin, when nobody knows what the account was', async () => {
		const nora = await seed('nora', { role: 'user', deactivatedAt: new Date(Date.now() - 24 * HOUR) });
		expect(await row('admin', nora.id)).toBeUndefined();
		expect(await row('staff', nora.id)).toMatchObject({ formerRole: null, deactivatedAt: expect.any(String) });

		expect((await ask('admin', 'reactivate', about('admin', nora))).status).toBe(404);
		expect((await read(nora.id)).role).toBe('user');
		expect((await ask('staff', 'reactivate', about('staff', nora))).status).toBe(200);
		expect((await read(nora.id)).role).toBe('staff');
	});

	it('never turns a former Staff into an Admin, nor the contrary by the wrong list', async () => {
		const staff = await seed('nora', { role: 'user', formerRole: 'staff' });
		const admin = await seed('noe', { role: 'user', formerRole: 'admin' });
		expect((await ask('admin', 'reactivate', about('admin', staff))).status).toBe(404);
		expect((await ask('staff', 'reactivate', about('staff', admin))).status).toBe(404);
	});

	it('is over once the purge has emptied the account', async () => {
		const [gone] = await testDb
			.insert(users)
			.values({ email: `${PREFIX}x@former-member.invalid`, firstName: 'Former', lastName: 'team member', passwordHash: '!', role: 'user', formerRole: 'staff' })
			.returning();
		expect(await row('staff', gone.id)).toBeUndefined();
		expect((await ask('staff', 'reactivate', about('staff', gone))).status).toBe(404);
	});

	it('does not touch an account that works', async () => {
		const nora = await seed('nora');
		expect((await ask('staff', 'reactivate', about('staff', nora))).status).toBe(404);
	});
});

describe('a new account', () => {
	it.each(['staff', 'admin'] as const)('is invited, and waits for its password (%s)', async (list) => {
		const { status, said } = await ask(list, 'create', nina({ email: ` ${at('nina').toUpperCase()} `, firstName: ' Nina ' }));
		expect([status, said]).toEqual([201, { success: `Invitation envoyée à ${at('nina')}` }]);

		const account = await byEmail(at('nina'));
		expect(account).toMatchObject({ role: list, firstName: 'Nina', phone: null });
		const token = tokenIn(list === 'admin' ? mail.sendAdminInviteEmail : mail.sendStaffInviteEmail);
		expect(await linkWorks(token)).toMatchObject({ valid: true, lasts: '7 jours' });
		expect((account.passwordResetExpires!.getTime() - Date.now()) / HOUR).toBeCloseTo(7 * 24, 1);
		expect(await row(list, account.id)).toMatchObject({ invitation: 'waiting' });

		await choose(token);
		expect(await row(list, account.id)).toMatchObject({ invitation: null });
		expect(await signIn(at('nina'), 'brand-new-pass-789')).toMatchObject({ status: 302 });
		expect(await choose(token, 'another-pass-000')).toMatchObject({ status: 410 });
	});

	it.each([
		[{ email: 'nina.essai' }, 'email'],
		[{ email: 'nina@essai' }, 'email'],
		[{ email: 'nina essai@example.com' }, 'email'],
		[{ email: `${'a'.repeat(250)}@example.com` }, 'email'],
		[{ email: '' }, 'email'],
		[{ firstName: '  ' }, 'firstName'],
		[{ lastName: '' }, 'lastName'],
		[{ phone: '12' }, 'phone'],
	])('is refused with %o, under the field, and creates nothing', async (wrong, field) => {
		const { status, said } = await ask('admin', 'create', nina(wrong as Record<string, string>));
		expect([status, said.field]).toEqual([400, field]);
		expect(said.error).toBeTruthy();
		expect(await everyone()).toBe(1);
		expect(messagesSent()).toBe(0);
	});

	it('is refused for the address of someone, whatever its capitals', async () => {
		await seed('nora', { email: at('Nora') });
		for (const list of ['staff', 'admin'] as const) {
			const { status, said } = await ask(list, 'create', nina({ email: at('nora') }));
			expect([status, said]).toEqual([409, { error: 'Un compte existe déjà avec cet email.', field: 'email' }]);
		}
	});

	it('is made once when it is asked for twice at the same moment', async () => {
		const answers = await Promise.all([ask('staff', 'create', nina()), ask('admin', 'create', nina())]);
		expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
		expect(answers.find(({ status }) => status === 409)!.said.error).toBe('Un compte existe déjà avec cet email.');
	});

	it('offers to bring back the deactivated account that has the address', async () => {
		const nora = await seed('nora', { role: 'user', formerRole: 'admin', deactivatedAt: new Date('2026-12-25T11:00:00Z') });
		const { status, said } = await ask('staff', 'create', nina({ email: at('NORA') }));
		expect([status, said]).toEqual([
			409,
			{
				error: 'Cette personne a déjà un compte, désactivé le 25 décembre. Le réactiver ?',
				field: 'email',
				sleeping: { id: nora.id, firstName: 'Nora', lastName: 'Lindqvist', formerRole: 'admin' },
			},
		]);
		expect(await everyone()).toBe(2);
	});

	it('says when the invitation did not leave, closes its link, and writes no secret in the log', async () => {
		let token = '';
		mail.sendStaffInviteEmail.mockImplementationOnce(async ({ resetToken }) => {
			token = resetToken;
			throw Object.assign(new Error(`insert … ${resetToken}`), { code: '57014' });
		});
		const { status, said } = await ask('staff', 'create', nina());
		expect([status, said]).toEqual([
			201,
			{ warning: 'Le compte de Nina Essai est créé, mais l’invitation n’est pas partie. Utilisez « Renvoyer l’invitation ».', unsent: true },
		]);
		const account = await byEmail(at('nina'));
		expect(await row('staff', account.id)).toMatchObject({ invitation: 'expired' });
		expect(JSON.stringify([said, log.error.mock.calls, log.info.mock.calls])).not.toContain(token);

		const again = await ask('staff', 'reset-password', about('staff', account));
		expect(again.said.success).toBe(`Invitation envoyée à ${at('nina')}`);
		expect(await linkWorks(tokenIn(mail.sendStaffInviteEmail))).toMatchObject({ valid: true, lasts: '7 jours' });
	});
});

describe('a new link', () => {
	it.each(['staff', 'admin'] as const)('for a new password works 24 hours, once, and closes the one before (%s)', async (list) => {
		const nora = await seed('nora', { role: list });
		const send = list === 'admin' ? mail.sendAdminPasswordResetEmail : mail.sendStaffPasswordResetEmail;
		await ask(list, 'reset-password', about(list, nora));
		const first = tokenIn(send);
		const { said } = await ask(list, 'reset-password', about(list, nora));
		expect(said).toEqual({ success: `Un email est parti à ${nora.email}` });
		const second = tokenIn(send);

		expect(await linkWorks(first)).toMatchObject({ valid: false });
		expect(await linkWorks(second)).toMatchObject({ valid: true, lasts: '24 heures' });
		expect(await signIn(nora.email)).toMatchObject({ status: 302 });

		const [phone, computer] = [(await store.createSession(nora.id)).id, (await store.createSession(nora.id)).id];
		const twice = await Promise.all([choose(second), choose(second, 'another-pass-000')]);
		expect(twice.filter((answer) => answer && 'success' in answer)).toHaveLength(1);
		for (const session of [phone, computer]) expect(await store.validateSession(session)).toBeNull();
	});

	it('is the invitation again while the password is not chosen, even after 7 days', async () => {
		await ask('staff', 'create', nina());
		const account = await byEmail(at('nina'));
		const first = tokenIn(mail.sendStaffInviteEmail);
		await testDb.update(users).set({ passwordResetExpires: new Date(Date.now() - 1000) }).where(eq(users.id, account.id));
		expect(await linkWorks(first)).toMatchObject({ valid: false });
		expect(await choose(first)).toMatchObject({ status: 410 });
		expect(await row('staff', account.id)).toMatchObject({ invitation: 'expired' });

		await ask('staff', 'reset-password', about('staff', account));
		expect(mail.sendStaffPasswordResetEmail).not.toHaveBeenCalled();
		expect(await linkWorks(tokenIn(mail.sendStaffInviteEmail))).toMatchObject({ valid: true, lasts: '7 jours' });
		expect(await row('staff', account.id)).toMatchObject({ invitation: 'waiting' });
	});

	it('knows an invitation sent before this was written, and keeps the password given with it', async () => {
		const { hashResetToken } = await import('../../src/lib/server/utils/password');
		const createdAt = new Date(Date.now() - 30 * HOUR);
		const nora = await seed('nora', { createdAt, passwordResetToken: hashResetToken('x'), passwordResetExpires: new Date(createdAt.getTime() + 24 * HOUR) });
		expect(await row('staff', nora.id)).toMatchObject({ invitation: 'expired' });
		await ask('staff', 'reset-password', about('staff', nora));
		expect(mail.sendStaffInviteEmail).toHaveBeenCalledOnce();
		expect(await row('staff', nora.id)).toMatchObject({ invitation: 'waiting' });
		expect(await signIn(nora.email)).toMatchObject({ status: 302 });
	});

	it('says that it did not leave', async () => {
		const nora = await seed('nora');
		mail.sendStaffPasswordResetEmail.mockRejectedValueOnce(new Error('no queue'));
		const { status, said } = await ask('staff', 'reset-password', about('staff', nora));
		expect([status, said.error]).toEqual([500, 'Le lien n’a pas pu être envoyé. Réessayez.']);
		// Someone who has a password is not taken for a guest who waits for theirs.
		expect(await row('staff', nora.id)).toMatchObject({ invitation: null });
	});
});

describe('a correction', () => {
	it.each(['staff', 'admin'] as const)('changes the names and the phone, and sends nothing (%s)', async (list) => {
		const nora = await seed('nora', { role: list, email: at('Nora') });
		const { status } = await ask(list, 'edit', { ...about(list, nora), firstName: ' Norah ', lastName: 'Lind', email: at('nora'), phone: '06 12 34 56 78' });
		expect(status).toBe(200);
		expect(await read(nora.id)).toMatchObject({ firstName: 'Norah', lastName: 'Lind', email: nora.email, phone: '06 12 34 56 78' });
		expect(messagesSent()).toBe(0);
	});

	it('of the name leaves alone an address that could not be given to a new account', async () => {
		const email = `${PREFIX}system@germinal.com`;
		const system = await seed('system', { role: 'admin', email });
		expect((await ask('admin', 'edit', { ...about('admin', system), ...nina({ email }) })).status).toBe(200);
		expect(await read(system.id)).toMatchObject({ firstName: 'Nina', email });

		const { status, said } = await ask('staff', 'create', nina({ email: `${PREFIX}other@germinal.com` }));
		expect([status, said.field]).toEqual([400, 'email']);
	});

	it('of the address before the first sign-in sends the invitation there, and closes the old link', async () => {
		await ask('staff', 'create', nina({ email: at('nnia') }));
		const account = await byEmail(at('nnia'));
		const old = tokenIn(mail.sendStaffInviteEmail);

		const { said } = await ask('staff', 'edit', { ...about('staff', account), ...nina() });
		expect(said).toEqual({ success: `Invitation envoyée à ${at('nina')}` });
		expect(mail.sendStaffInviteEmail.mock.lastCall![0].email).toBe(at('nina'));
		expect(mail.sendAddressChangedEmails).not.toHaveBeenCalled();
		expect(await linkWorks(old)).toMatchObject({ valid: false });
		expect(await linkWorks(tokenIn(mail.sendStaffInviteEmail))).toMatchObject({ valid: true, lasts: '7 jours' });
	});

	it('of the address of someone who signs in tells both addresses, and closes the link under way', async () => {
		const nora = await seed('nora', { role: 'admin' });
		await ask('admin', 'reset-password', about('admin', nora));
		const old = tokenIn(mail.sendAdminPasswordResetEmail);

		await ask('admin', 'edit', { ...about('admin', nora), ...nina() });
		expect(mail.sendAddressChangedEmails).toHaveBeenCalledExactlyOnceWith({ firstName: 'Nina', role: 'admin', oldEmail: nora.email, newEmail: at('nina') });
		expect(mail.sendAdminInviteEmail).not.toHaveBeenCalled();
		expect(await linkWorks(old)).toMatchObject({ valid: false });
		expect(await signIn(nora.email)).toMatchObject({ status: 400 });
		expect(await signIn(at('nina'))).toMatchObject({ status: 302 });
	});

	it('is saved all the same when the email that tells it does not leave, and says so', async () => {
		const nora = await seed('nora');
		mail.sendAddressChangedEmails.mockRejectedValueOnce(new Error('no queue'));
		const { said } = await ask('staff', 'edit', { ...about('staff', nora), ...nina() });
		expect(said).toMatchObject({ unsent: true, warning: expect.stringContaining('n’est pas parti') });
		expect((await read(nora.id)).email).toBe(at('nina'));
	});

	it('is refused with a wrong address, or that of another account, working or not', async () => {
		const nora = await seed('nora');
		await seed('taken', { role: 'admin' });
		await seed('asleep', { role: 'user', formerRole: 'staff' });
		const edit = async (email: string) => {
			const { status, said } = await ask('staff', 'edit', { ...about('staff', nora), ...nina({ email }) });
			return [status, said.field, said.error];
		};
		expect((await edit('nina.essai')).slice(0, 2)).toEqual([400, 'email']);
		expect(await edit(at('TAKEN'))).toEqual([409, 'email', 'Un compte existe déjà avec cet email.']);
		expect(await edit(at('asleep'))).toEqual([409, 'email', 'Un compte désactivé a déjà cet email.']);
		expect(await read(nora.id)).toEqual(nora);
	});
});

describe('« Mot de passe oublié ? »', () => {
	const SENT = { sent: 'Si un compte existe avec cette adresse, un email vient de partir.' };

	it.each(['admin', 'staff'] as const)('answers the same, known, unknown or deactivated, before it looks for the account (%s)', async (app) => {
		const nora = await seed('nora', { email: at('Nora'), role: 'admin' });
		const asleep = await seed('asleep', { role: 'user', formerRole: 'admin' });
		const looked = vi.spyOn(testDb, 'transaction');

		const answers = [];
		for (const email of [at('nora'), at('nobody'), asleep.email]) answers.push(await forget(email, app));

		expect(looked).not.toHaveBeenCalled();
		expect(messagesSent()).toBe(0);
		expect((await read(nora.id)).passwordResetToken).toBeNull();
		for (const said of answers) expect(said).toEqual({ answer: SENT, headers: [] });

		await afterwards();
		looked.mockRestore();
		const send = app === 'admin' ? mail.sendAdminPasswordResetEmail : mail.sendStaffPasswordResetEmail;
		expect(send).toHaveBeenCalledExactlyOnceWith({ email: nora.email, resetToken: expect.any(String) });
		expect(messagesSent()).toBe(1);
		expect(await linkWorks(tokenIn(send))).toMatchObject({ valid: true, lasts: '24 heures' });
	});

	it('leads a Staff to their own app, even from the login of the Admin app', async () => {
		await seed('nora');
		await forget(at('nora'), 'admin');
		await afterwards();
		expect(mail.sendStaffPasswordResetEmail).toHaveBeenCalledOnce();
		expect(messagesSent()).toBe(1);
	});

	it('sends the invitation again to someone who has never chosen a password: a stranger cannot shorten it', async () => {
		await ask('staff', 'create', nina());
		await forget(at('nina'));
		await afterwards();
		expect(mail.sendStaffInviteEmail).toHaveBeenCalledTimes(2);
		expect(await linkWorks(tokenIn(mail.sendStaffInviteEmail))).toMatchObject({ valid: true, lasts: '7 jours' });
	});

	it('is counted apart from the login, and past the limit says the same of every address', async () => {
		await seed('nora');
		checkRateLimit.mockResolvedValue({ status: 'denied', retryAfterSeconds: 700 });
		const [known, unknown] = [await forget(at('nora')), await forget(at('nobody'))];
		expect(known).toEqual(unknown);
		expect(known.answer).toMatchObject({ status: 429, data: { error: 'Trop de demandes. Réessayez dans 12 minutes.' } });
		expect(checkRateLimit.mock.calls).toEqual([
			['forgotten-password', '198.51.100.9'],
			['forgotten-password', '198.51.100.9'],
		]);
		await afterwards();
		expect(messagesSent()).toBe(0);

		checkRateLimit.mockResolvedValue({ status: 'unavailable' });
		expect((await forget(at('nora'))).answer).toMatchObject({ status: 503 });
	});

	it('refuses what cannot be an address, and is only on the addresses of the two apps', async () => {
		expect((await forget('nina.essai')).answer).toMatchObject({ status: 400, data: { field: 'email' } });
		await expect(forget(at('nora'), 'public')).rejects.toMatchObject({ status: 404 });
	});

	it('writes neither the address nor the link in the log when it fails', async () => {
		await seed('nora');
		vi.spyOn(testDb, 'transaction').mockRejectedValueOnce(Object.assign(new Error(`params: ${at('nora')}`), { code: '57014' }));
		expect((await forget(at('nora'))).answer).toEqual(SENT);
		await afterwards();
		expect(log.error).toHaveBeenCalledExactlyOnceWith({ reason: '57014' }, expect.any(String));
	});
});

describe('the lists', () => {
	it('are in the order of the last names, accents aside, and hold no secret', async () => {
		await seed('c', { firstName: 'Zoé', lastName: 'Éloi' });
		await seed('a', { firstName: 'Adam', lastName: 'durand' });
		await seed('b', { firstName: 'Zoé', lastName: 'Eloi-Martin' });
		await seed('d', { firstName: 'Abel', lastName: 'Zola', role: 'user', formerRole: 'staff' });
		const rows = await listed('staff');
		expect(rows.map(({ lastName }: User) => lastName)).toEqual(['durand', 'Éloi', 'Eloi-Martin', 'Zola']);
		expect(Object.keys(rows[0]).sort()).toEqual(
			['createdAt', 'deactivatedAt', 'email', 'eventsToCome', 'firstName', 'formerRole', 'id', 'invitation', 'lastName', 'phone', 'role'].sort()
		);
	});

	it('name the Events to come of each person, soonest first, on the clock of the Event', async () => {
		const zone = 'Asia/Tokyo';
		const nora = await seed('nora');
		const [role] = await testDb.insert(staffRoles).values({ name: `${PREFIX}role`, permissions: [] }).returning();
		const today = dayOf(new Date(), zone);
		const made: string[] = [];
		async function event(titleFr: string, day: string | null, kinds: ('lunch' | 'dinner')[] = ['dinner']) {
			const [{ id }] = await testDb.insert(events).values({ titleFr, timeZone: zone }).returning();
			made.push(id);
			await testDb.insert(eventStaff).values({ eventId: id, userId: nora.id, staffRoleId: role.id });
			if (!day) return;
			const [{ id: dayId }] = await testDb.insert(eventDays).values({ eventId: id, date: day }).returning();
			for (const kind of kinds) await testDb.insert(eventServices).values({ dayId, kind, defaultSeatingDurationMinutes: 90 });
		}
		// Noon in Tokyo: no Day is about to end.
		const { listAccounts } = await import('../../src/lib/server/services/team-accounts');
		const noon = wallClockToInstant(today, 12 * 60, zone);
		try {
			await event('Sans date', null);
			await event('Marché', addDays(today, 1), ['lunch', 'dinner']);
			await event('Passé', addDays(today, -3));
			await event('Table d’hiver', today);
			await event('Brunch', today, ['lunch']);
			const { eventsToCome } = (await listAccounts('staff', noon)).find(({ id }) => id === nora.id)!;
			expect(eventsToCome.slice(0, 2).sort()).toEqual(['Brunch, aujourd’hui', 'Table d’hiver, ce soir']);
			expect(eventsToCome.slice(2)).toEqual(['Marché, demain', 'Sans date']);
		} finally {
			for (const id of made) await testDb.delete(events).where(eq(events.id, id));
			await testDb.delete(staffRoles).where(eq(staffRoles.id, role.id));
		}
	});

	it('mark a deactivated person in the team of an Event', async () => {
		const nora = await seed('nora');
		const [role] = await testDb.insert(staffRoles).values({ name: `${PREFIX}role`, permissions: [] }).returning();
		const [event] = await testDb.insert(events).values({ titleFr: 'Table d’hiver' }).returning();
		try {
			await testDb.insert(eventStaff).values({ eventId: event.id, userId: nora.id, staffRoleId: role.id });
			await ask('staff', 'deactivate', about('staff', nora));
			const { getStaffForEvent } = await import('../../src/lib/server/services/event-staff');
			expect((await getStaffForEvent(event.id)).map(({ user }) => user.role)).toEqual(['user']);
		} finally {
			await testDb.delete(events).where(eq(events.id, event.id));
			await testDb.delete(staffRoles).where(eq(staffRoles.id, role.id));
		}
	});
});

describe('what the Journal keeps of an account', () => {
	beforeEach(async () => void (await testDb.delete(auditLog)));

	/** What the Journal keeps, oldest first. */
	const kept = async () =>
		testDb.select().from(auditLog).orderBy(asc(auditLog.createdAt));
	/** What its page says, oldest first, with no-break spaces written as spaces. */
	const said = async () =>
		(await readJournal({ par: '', type: '' })).entries.map((entry) => sentenceText(entry.sentence).replace(/\s/g, ' ')).reverse();
	const facts = async () =>
		(await kept()).map(({ adminId, action, entityType, entityId, metadata }) => ({ adminId, action, entityType, entityId, metadata }));
	const sentences = async () => (await said()).filter((sentence) => sentence.startsWith('Compte') || sentence.includes(' à '));

	it.each(['staff', 'admin'] as const)('keeps it made, corrected, sent a link, closed and brought back (%s)', async (list) => {
		await ask(list, 'create', nina({ phone: '06 12 34 56 78' }));
		const { id } = await byEmail(at('nina'));
		await ask(list, 'edit', { [`${list}Id`]: id, ...nina({ firstName: 'Ninon', email: at('ninon'), phone: '06 98 76 54 32' }) });
		await ask(list, 'reset-password', { [`${list}Id`]: id });
		await choose(tokenIn(list === 'admin' ? mail.sendAdminInviteEmail : mail.sendStaffInviteEmail));
		await ask(list, 'reset-password', { [`${list}Id`]: id });
		await ask(list, 'deactivate', { [`${list}Id`]: id });
		await ask(list, 'reactivate', { [`${list}Id`]: id });

		const line = (action: string, metadata: object = {}) => ({
			adminId: boss.id,
			action,
			entityType: 'user',
			entityId: id,
			metadata: { role: list, ...metadata },
		});
		// Choosing the password with the link is nobody's action of an Admin: no line.
		expect(await facts()).toEqual([
			line('account.create'),
			line('account.update', { changed: ['name', 'email', 'phone'] }),
			line('account.link', { kind: 'invitation' }),
			line('account.link', { kind: 'password' }),
			line('account.deactivate'),
			line('account.reactivate'),
		]);
		const role = list === 'admin' ? 'Admin' : 'Staff';
		expect(await sentences()).toEqual([
			`Compte ${role} de Ninon Essai créé`,
			`Compte ${role} de Ninon Essai changé : nom, email, téléphone`,
			'Invitation renvoyée à Ninon Essai',
			'Lien pour un nouveau mot de passe envoyé à Ninon Essai',
			`Compte ${role} de Ninon Essai désactivé`,
			`Compte ${role} de Ninon Essai réactivé`,
		]);
		const written = JSON.stringify((await kept()).map(({ metadata }) => metadata));
		for (const personal of ['Nin', 'Essai', '@', '06', 'token']) expect(written).not.toContain(personal);
	});

	it('keeps only what a correction changed, and nothing when nothing changed', async () => {
		const nora = await seed('nora', { phone: '06 12 34 56 78' });
		const same = { staffId: nora.id, firstName: ' Nora ', lastName: 'Lindqvist', email: nora.email.toUpperCase(), phone: '06 12 34 56 78' };

		expect((await ask('staff', 'edit', same)).status).toBe(200);
		expect(await kept()).toEqual([]);

		await ask('staff', 'edit', { ...same, phone: '' });
		expect(await said()).toEqual(['Compte Staff de Nora Lindqvist changé : téléphone']);
	});

	it('writes nothing for what was refused, nor for a link that did not leave', async () => {
		const nora = await seed('nora');
		await seed('taken');
		await ask('staff', 'create', nina({ email: at('taken') }));
		await ask('staff', 'edit', { staffId: nora.id, ...nina({ email: at('taken') }) });
		await ask('staff', 'reactivate', { staffId: nora.id });
		await ask('admin', 'deactivate', { adminId: boss.id });
		mail.sendStaffPasswordResetEmail.mockRejectedValue(new Error('down'));
		expect((await ask('staff', 'reset-password', { staffId: nora.id })).status).toBe(500);

		expect(await kept()).toEqual([]);
	});

	it('does what is asked when the Journal refuses the line', async () => {
		const nora = await seed('nora');
		// A line the database cannot take.
		await testDb.execute(sql`ALTER TABLE audit_log ADD CONSTRAINT refuse_accounts CHECK (entity_type <> 'user') NOT VALID`);
		try {
			expect((await ask('staff', 'create', nina())).status).toBe(201);
			expect((await ask('staff', 'edit', { staffId: nora.id, ...nina({ email: nora.email }) })).status).toBe(200);
			expect((await ask('staff', 'reset-password', { staffId: nora.id })).status).toBe(200);
			expect((await ask('staff', 'deactivate', { staffId: nora.id })).status).toBe(200);
			expect((await read(nora.id)).role).toBe('user');
			expect((await ask('staff', 'reactivate', { staffId: nora.id })).status).toBe(200);
		} finally {
			await testDb.execute(sql`ALTER TABLE audit_log DROP CONSTRAINT refuse_accounts`);
		}
		expect(await read(nora.id)).toMatchObject({ role: 'staff', firstName: 'Nina' });
		expect(await byEmail(at('nina'))).toBeDefined();
		expect(await kept()).toEqual([]);
	});
});

// @vitest-environment node
import { isRedirect } from '@sveltejs/kit';
import { describe, it, expect, vi } from 'vitest';

// One known user whose password always verifies; the role varies per test.
const knownUser = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		select: () => ({
			from: () => ({ where: async () => (knownUser.value ? [knownUser.value] : []) }),
		}),
	},
}));
vi.mock('#lib/server/env.ts', () => ({ env: { USE_MOCK_DATA: false } }));
vi.mock('#lib/server/rate-limit.ts', () => ({
	checkRateLimit: vi.fn().mockResolvedValue({ status: 'allowed' }),
	resetLoginRateLimit: vi.fn(),
	loginWaitSeconds: vi.fn().mockResolvedValue(0),
}));
const createSession = vi.hoisted(() => vi.fn(async () => ({ id: 's1' })));
vi.mock('#lib/server/session.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/session.ts')>()),
	createSession,
	deleteSession: vi.fn(),
}));
vi.mock('argon2', () => ({ hash: vi.fn(async () => 'h'), verify: vi.fn(async () => true) }));
// The staff member works on one Event.
vi.mock('#lib/server/services/staff-portal.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/services/staff-portal.ts')>()),
	listStaffEvents: async () => [{ event: { id: 'e1' } }],
}));

import { actions, load } from '../../../src/routes/(auth)/login/+page.server';
import { POST as logout } from '../../../src/routes/(auth)/logout/+server';
import * as moneyAlerts from '#lib/server/services/money-alerts.ts';
import * as adminLayout from '../../../src/routes/(admin)/+layout.server';
import * as adminPagesLayout from '../../../src/routes/(admin)/admin/+layout.server';
import * as staffLayout from '../../../src/routes/(staff)/+layout.server';
import * as staffHome from '../../../src/routes/(staff)/staff/+page.server';
import * as staffTasks from '../../../src/routes/(staff)/staff/taches/+page.server';
import * as staffPassword from '../../../src/routes/(staff)/staff/change-password/+page.server';
import * as staffEvent from '../../../src/routes/(staff)/staff/events/[id]/+page.server';

const STAFF_DOMAIN = { host: 'staff-staging.germinalstudio.co', locals: { isAdminDomain: false, isStaffDomain: true } };
const ADMIN_DOMAIN = { host: 'admin-staging.germinalstudio.co', locals: { isAdminDomain: true, isStaffDomain: false } };
const PUBLIC_SITE = { host: 'staging.germinalstudio.co', locals: { isAdminDomain: false, isStaffDomain: false } };
// One address for both apps, as on the demo.
const LOCALHOST = { host: 'localhost', locals: { isAdminDomain: true, isStaffDomain: true } };
const STAFF_APP = 'https://staff-staging.germinalstudio.co/staff';

/** Where the browser is sent, or the answer it gets if it stays there. */
async function outcome(answer: () => unknown): Promise<any> {
	try {
		return await answer();
	} catch (thrown) {
		if (isRedirect(thrown)) return thrown.location;
		throw thrown;
	}
}

const cookies = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };

function loginAs(role: string, domain: typeof STAFF_DOMAIN, loginPage = '/login') {
	knownUser.value = { id: 'u1', email: 'a@example.com', role, passwordHash: 'h' };
	const form = new FormData();
	form.set('email', 'a@example.com');
	form.set('password', 'secret');
	const url = new URL(loginPage, `https://${domain.host}`);
	return outcome(() =>
		actions.default({
			request: new Request(url, { method: 'POST', body: form }),
			cookies,
			locals: { ...domain.locals },
			url,
			getClientAddress: () => '198.51.100.9',
		} as any),
	);
}

/** Opens a page: the login page, or one of an app, through its layout or its own `load`. */
function open(user: { role: string } | null, page: { load: unknown }, domain: typeof STAFF_DOMAIN, path: string) {
	const url = new URL(path, `https://${domain.host}`);
	return outcome(() => (page.load as (event: any) => unknown)({ locals: { ...domain.locals, user }, url, cookies, params: { id: 'e1' }, getClientAddress: () => '198.51.100.9' }));
}
const openSignedInAs = (role: string, page: { load: unknown }, domain: typeof STAFF_DOMAIN, path = '/login') => open({ role }, page, domain, path);

describe('where a login lands', () => {
	it('sends everyone to the Staff portal on the staff subdomain, Admins included', async () => {
		expect(await loginAs('admin', STAFF_DOMAIN)).toBe('/staff');
		expect(await loginAs('staff', STAFF_DOMAIN)).toBe('/staff');
		expect(await openSignedInAs('admin', { load }, STAFF_DOMAIN)).toBe('/staff');
	});

	it('sends an Admin to the back office on the admin subdomain', async () => {
		expect(await loginAs('admin', ADMIN_DOMAIN)).toBe('/admin');
		expect(await openSignedInAs('admin', { load }, ADMIN_DOMAIN)).toBe('/admin');
	});

	it('sends a staff member from the admin subdomain to the Staff portal, at its own address', async () => {
		expect(await loginAs('staff', ADMIN_DOMAIN)).toBe(STAFF_APP);
		expect(await openSignedInAs('staff', { load }, ADMIN_DOMAIN)).toBe(STAFF_APP);
	});

	it('lets the role decide where one address serves both apps', async () => {
		expect(await loginAs('admin', LOCALHOST)).toBe('/admin');
		expect(await loginAs('staff', LOCALHOST)).toBe('/staff');
	});

	it.each([STAFF_DOMAIN, ADMIN_DOMAIN, LOCALHOST])('refuses a deactivated account and says why: $host', async (domain) => {
		expect(await loginAs('user', domain)).toMatchObject({
			status: 403,
			data: { error: 'Ce compte est désactivé. Adressez-vous à un administrateur.' },
		});
		expect(createSession).not.toHaveBeenCalled();
	});
});

const adminLayouts = [adminLayout, adminPagesLayout];

describe('an app opened at an address that is not its own', () => {
	// The emails and texts sent before the Staff app had its address lead to the public one.
	it.each(['/staff', '/staff/taches', '/staff/events/e1?onglet=brief'])('the Staff app: the same page, at its address: %s', async (path) => {
		for (const domain of [PUBLIC_SITE, ADMIN_DOMAIN]) {
			for (const user of [null, { role: 'staff' }]) {
				expect(await open(user, staffLayout, domain, path)).toBe(`https://${STAFF_DOMAIN.host}${path}`);
			}
		}
	});

	it('the back office: nothing, not even where it is', async () => {
		for (const layout of adminLayouts) {
			for (const user of [null, { role: 'admin' }]) {
				await expect(open(user, layout, PUBLIC_SITE, '/admin')).rejects.toMatchObject({ status: 404 });
			}
		}
	});
});

describe('an app opened with an account it is not for', () => {
	it('takes a staff member from the back office to the Staff portal, at its own address', async () => {
		for (const layout of adminLayouts) {
			expect(await openSignedInAs('staff', layout, ADMIN_DOMAIN, '/admin/reservations')).toBe(STAFF_APP);
			expect(await openSignedInAs('staff', layout, LOCALHOST, '/admin/reservations')).toBe('/staff');
		}
	});

	it('leaves a deactivated account on the login page, and does not send it round in circles', async () => {
		for (const layout of adminLayouts) expect(await openSignedInAs('user', layout, ADMIN_DOMAIN, '/admin')).toBe('/login');
		expect(await openSignedInAs('user', staffLayout, STAFF_DOMAIN, '/staff')).toBe('/login');
		for (const domain of [ADMIN_DOMAIN, STAFF_DOMAIN]) {
			expect(await openSignedInAs('user', { load }, domain)).toHaveProperty('showMockCredentials');
		}
	});
});

describe('the menu of the back office', () => {
	it('says that a count is not known rather than zero, and opens', async () => {
		const counted = vi.spyOn(moneyAlerts, 'moneyAlertCounts').mockRejectedValue(new Error('no database'));
		expect(await openSignedInAs('admin', adminLayout, ADMIN_DOMAIN, '/admin')).toMatchObject({ moneyAlertsTotal: null, newDemandesCount: 0 });
		counted.mockRestore();
	});
});

describe('a page opened signed out', () => {
	it.each([
		['admin', '/admin/reservations?page=2', ADMIN_DOMAIN, [adminLayout, adminPagesLayout]],
		['staff', '/staff/events/e1?onglet=brief', STAFF_DOMAIN, [staffLayout, staffEvent]],
		['staff', '/staff/taches', STAFF_DOMAIN, [staffLayout, staffTasks]],
		['staff', '/staff/change-password', STAFF_DOMAIN, [staffLayout, staffPassword]],
		['staff', '/staff', STAFF_DOMAIN, [staffLayout, staffHome]],
	] as const)('is the one that signing in leads to: %s, %s', async (role, path, domain, loads) => {
		// They run together: whichever answers first, the way back is the same.
		for (const page of loads) {
			const loginPage = await open(null, page, domain, path);

			expect(loginPage).toMatch(/^\/login/);
			expect(await loginAs(role, domain, loginPage)).toBe(path);
			expect(await openSignedInAs(role, { load }, domain, loginPage)).toBe(path);
		}
	});

	it('gives way to the home page of the app when it is not for this account', async () => {
		expect(await loginAs('staff', STAFF_DOMAIN, '/login?retour=/staff/events/e2')).toBe('/staff');
		expect(await loginAs('staff', ADMIN_DOMAIN, '/login?retour=/admin/reservations')).toBe(STAFF_APP);
		expect(await loginAs('admin', ADMIN_DOMAIN, '/login?retour=https://example.com/admin')).toBe('/admin');
	});
});

describe('what the login page has to say', () => {
	const loginPage = async (path: string, sessionCookie?: string) => {
		cookies.get.mockReturnValueOnce(sessionCookie);
		return open(null, { load }, STAFF_DOMAIN, path);
	};

	it('that the session has expired, when its cookie is still there', async () => {
		expect(await loginPage('/login?retour=/staff/taches', 'token')).toMatchObject({ sessionExpired: true, notSaved: false });
	});

	it('that the last action was not recorded, when it led here', async () => {
		expect(await loginPage('/login?retour=/staff/taches&a-refaire=', 'token')).toMatchObject({ notSaved: true });
	});

	it('nothing to someone who has signed out, or comes for the first time', async () => {
		expect(await loginPage('/login')).toMatchObject({ sessionExpired: false, notSaved: false });
	});

	it('knows it because the cookie outlives the session, whose end is in the database', async () => {
		cookies.set.mockClear();
		await loginAs('staff', STAFF_DOMAIN);

		const [, , { maxAge }] = cookies.set.mock.calls[0];
		expect(maxAge / (24 * 60 * 60)).toBe(400);
	});
});

describe('where a sign-out lands', () => {
	it.each([STAFF_DOMAIN, ADMIN_DOMAIN, LOCALHOST])('on the login page of the same address: $host', async ({ host }) => {
		const cookies = { get: () => 's1', delete: vi.fn() };
		const url = new URL(`https://${host}/logout`);

		expect(await outcome(() => logout({ cookies, url } as any))).toBe('/login');
		// The session's, and the one without which no page kept by the browser is shown.
		expect(cookies.delete).toHaveBeenCalledTimes(2);
	});
});

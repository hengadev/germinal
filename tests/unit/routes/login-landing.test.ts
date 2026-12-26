// @vitest-environment node
import { isRedirect } from '@sveltejs/kit';
import { describe, it, expect, vi } from 'vitest';

// One known user whose password always verifies; the role varies per test.
const knownUser = vi.hoisted(() => ({ value: null as null | Record<string, unknown> }));
vi.mock('#lib/server/db/index.ts', () => ({
	db: {
		select: () => ({
			from: () => ({ where: () => ({ limit: async () => (knownUser.value ? [knownUser.value] : []) }) }),
		}),
	},
}));
vi.mock('#lib/server/env.ts', () => ({ env: { USE_MOCK_DATA: false } }));
vi.mock('#lib/server/rate-limit.ts', () => ({
	checkRateLimit: vi.fn().mockResolvedValue({ status: 'allowed' }),
	resetLoginRateLimit: vi.fn(),
}));
const createSession = vi.hoisted(() => vi.fn(async () => ({ id: 's1' })));
vi.mock('#lib/server/session.ts', () => ({ createSession, deleteSession: vi.fn() }));
vi.mock('argon2', () => ({ hash: vi.fn(async () => 'h'), verify: vi.fn(async () => true) }));

import { actions, load } from '../../../src/routes/(auth)/login/+page.server';
import { POST as logout } from '../../../src/routes/(auth)/logout/+server';
import * as adminLayout from '../../../src/routes/(admin)/+layout.server';
import * as adminPagesLayout from '../../../src/routes/(admin)/admin/+layout.server';
import * as staffLayout from '../../../src/routes/(staff)/+layout.server';

const STAFF_DOMAIN = { host: 'staff-staging.germinalstudio.co', locals: { isAdminDomain: false, isStaffDomain: true } };
const ADMIN_DOMAIN = { host: 'admin-staging.germinalstudio.co', locals: { isAdminDomain: true, isStaffDomain: false } };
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

function loginAs(role: string, domain: typeof STAFF_DOMAIN) {
	knownUser.value = { id: 'u1', email: 'a@example.com', role, passwordHash: 'h' };
	const form = new FormData();
	form.set('email', 'a@example.com');
	form.set('password', 'secret');
	const url = new URL(`https://${domain.host}/login`);
	return outcome(() =>
		actions.default({
			request: new Request(url, { method: 'POST', body: form }),
			cookies: { set: vi.fn() },
			locals: { ...domain.locals },
			url,
			getClientAddress: () => '198.51.100.9',
		} as any),
	);
}

/** Opens a page with a session: the login page, or an app through its layout. */
function openSignedInAs(role: string, page: { load: unknown }, domain: typeof STAFF_DOMAIN, path = '/login') {
	const url = new URL(`https://${domain.host}${path}`);
	return outcome(() => (page.load as (event: any) => unknown)({ locals: { ...domain.locals, user: { role } }, url }));
}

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

describe('an app opened with an account it is not for', () => {
	const adminLayouts = [adminLayout, adminPagesLayout];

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

describe('where a sign-out lands', () => {
	it.each([STAFF_DOMAIN, ADMIN_DOMAIN, LOCALHOST])('on the login page of the same address: $host', async ({ host }) => {
		const cookies = { get: () => 's1', delete: vi.fn() };
		const url = new URL(`https://${host}/logout`);

		expect(await outcome(() => logout({ cookies, url } as any))).toBe('/login');
		expect(cookies.delete).toHaveBeenCalledOnce();
	});
});

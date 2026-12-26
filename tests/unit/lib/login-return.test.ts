// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

// The Events this person works on: only « e1 ».
vi.mock('#lib/server/services/staff-portal.ts', () => ({ listStaffEvents: async () => [{ event: { id: 'e1' } }] }));

import { loginFor, pageToReturnTo } from '../../../src/lib/server/login-return';

const STAFF_APP = 'https://staff-staging.germinalstudio.co';
const ADMIN_APP = 'https://admin-staging.germinalstudio.co';
// One address for both apps, as on the demo.
const DEMO = 'https://germinal.henga.dev';

const staff = { id: 'u1', role: 'staff' };
const admin = { id: 'u2', role: 'admin' };

describe('the login page that opens in place of a page', () => {
	const opened = (path: string, options?: { notSaved: boolean }) => {
		const login = new URL(loginFor(new URL(path, STAFF_APP), options), STAFF_APP);
		return { path: login.pathname, page: login.searchParams.get('retour'), notSaved: login.searchParams.has('a-refaire') };
	};

	it('remembers the page, with its parameters', () => {
		expect(opened('/staff/events/e1?onglet=cuisine&q=Zoé+%26+Lou')).toEqual({
			path: '/login',
			page: '/staff/events/e1?onglet=cuisine&q=Zo%C3%A9+%26+Lou',
			notSaved: false,
		});
	});

	it('has nothing to remember for the home pages, where signing in leads anyway', () => {
		expect(loginFor(new URL('/staff', STAFF_APP))).toBe('/login');
		expect(loginFor(new URL('/admin', ADMIN_APP))).toBe('/login');
	});

	it('remembers the page a form was sent from, and that nothing was recorded', () => {
		expect(opened('/staff/events/e1?/checkIn', { notSaved: true })).toEqual({
			path: '/login',
			page: '/staff/events/e1',
			notSaved: true,
		});
	});
});

describe('the page to go back to after signing in', () => {
	const asked = (page: string, user: typeof staff, app = STAFF_APP) =>
		pageToReturnTo(new URL(`/login?retour=${encodeURIComponent(page)}`, app), user);

	it('is the one that was asked for, with its parameters', async () => {
		expect(await asked('/staff/taches', staff)).toBe('/staff/taches');
		expect(await asked('/staff/events/e1?onglet=cuisine', staff)).toBe('/staff/events/e1?onglet=cuisine');
		expect(await asked('/admin/reservations?page=2', admin, ADMIN_APP)).toBe('/admin/reservations?page=2');
		expect(await asked('/admin/reservations', admin, DEMO)).toBe('/admin/reservations');
	});

	it('is none when no page was asked for', async () => {
		expect(await pageToReturnTo(new URL('/login', STAFF_APP), staff)).toBeNull();
	});

	it.each([
		'https://example.com/staff',
		'//example.com/staff',
		'/\\example.com/staff',
		'https://staff-staging.germinalstudio.co@example.com/staff',
		'https://staff.germinalstudio.co/staff',
		'javascript:alert(1)//staff',
		'http://[',
	])('is never on another site: %s', async (page) => {
		expect(await asked(page, staff)).toBeNull();
	});

	it.each(['/', '/login', '/staffing', '/staff/../api/health', '/events'])('is always a page of the two apps: %s', async (page) => {
		expect(await asked(page, staff)).toBeNull();
		expect(await asked(page, admin, DEMO)).toBeNull();
	});

	it('is one that this address and this account can open', async () => {
		expect(await asked('/admin/reservations', staff, DEMO)).toBeNull();
		expect(await asked('/admin/reservations', admin, STAFF_APP)).toBeNull();
		expect(await asked('/staff/taches', admin, ADMIN_APP)).toBeNull();
	});

	it('is not the Event of someone else: on a shared phone, another person may be signing in', async () => {
		expect(await asked('/staff/events/e2', staff)).toBeNull();
		expect(await asked('/staff/events/e2/anything', staff)).toBeNull();
	});
});

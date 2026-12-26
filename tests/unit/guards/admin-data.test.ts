// @vitest-environment node
/**
 * SvelteKit can be asked for the data of a page without running its layouts, where the
 * Admin app checks who comes in: the hook checks each of these requests.
 */
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

const validateSession = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/session.ts', () => ({ validateSession, deleteExpiredSessions: vi.fn() }));
vi.mock('#lib/server/db/index.ts', () => ({ runMigrations: () => new Promise(() => {}) }));
vi.mock('#lib/server/jobs/scheduler.ts', () => ({ initJobScheduler: vi.fn(), stopJobScheduler: vi.fn() }));
vi.mock('#lib/server/monitoring.ts', () => ({ initMonitoring: vi.fn(), captureException: vi.fn() }));
vi.mock('#lib/server/maintenance.ts', () => ({ isMaintenanceBypassPath: () => false, getMaintenanceState: async () => ({ effective: false }) }));

import { handle } from '../../../src/hooks.server';

const ADMIN_SITE = 'https://admin-staging.germinalstudio.co';
const STAFF_SITE = 'https://staff-staging.germinalstudio.co';
const PUBLIC_SITE = 'https://staging.germinalstudio.co';

const WAITLIST = { path: '/admin/waitlist', route: '/(admin)/admin/waitlist' };

/** What someone gets: the app's answer, the status of a refusal, or the address they are sent to. */
async function ask(role: string | null, { page = WAITLIST, site = ADMIN_SITE, data = true, method = 'GET' } = {}) {
	validateSession.mockResolvedValue(role && { id: 'u1', role });
	const url = new URL(page.path, site);
	const cookies = { get: () => 'token', set: vi.fn(), delete: vi.fn() };
	const event = { url, isDataRequest: data, route: { id: page.route }, request: new Request(url, { method }), locals: {}, cookies };
	try {
		return await (await handle({ event: event as any, resolve: async () => new Response('the app') })).text();
	} catch (thrown) {
		if (isHttpError(thrown)) return thrown.status;
		if (isRedirect(thrown)) return thrown.location;
		throw thrown;
	}
}

describe('the data of a page of the Admin app, asked for alone', () => {
	it('leads to the login page when signed out, with the way back', async () => {
		expect(await ask(null)).toBe('/login?retour=/admin/waitlist');
		// Signing in leads to the dashboard anyway.
		expect(await ask(null, { page: { path: '/admin', route: '/(admin)/admin' } })).toBe('/login');
	});

	it('is refused whatever the method: SvelteKit gives the data to any of them', async () => {
		expect(await ask(null, { method: 'POST' })).toBe('/login?retour=/admin/waitlist');
	});

	it('sends a staff member to their own app, and a deactivated account to the login page', async () => {
		expect(await ask('staff')).toBe(`${STAFF_SITE}/staff`);
		expect(await ask('user')).toBe('/login');
	});

	it.each([PUBLIC_SITE, STAFF_SITE])('does not exist at another address, even for an Admin: %s', async (site) => {
		expect(await ask(null, { site })).toBe(404);
		expect(await ask('admin', { site })).toBe(404);
	});

	it('is given to an Admin, at the address of the Admin app', async () => {
		expect(await ask('admin')).toBe('the app');
	});
});

describe('what the hook leaves to the app', () => {
	// Its layouts check who comes in, and their "not found" has a page of its own.
	it('a page of the Admin app opened in full', async () => {
		expect(await ask(null, { data: false })).toBe('the app');
		expect(await ask(null, { data: false, site: PUBLIC_SITE })).toBe('the app');
	});

	it('a form of the Admin app, which says that the session has expired', async () => {
		expect(await ask(null, { data: false, method: 'POST' })).toBe('the app');
	});

	it.each([
		{ page: { path: '/events', route: '/(public)/events' }, site: PUBLIC_SITE },
		{ page: { path: '/staff/taches', route: '/(staff)/staff/taches' }, site: STAFF_SITE },
	])('the data of a page that is not of the Admin app: $page.path', async (request) => {
		expect(await ask(null, request)).toBe('the app');
	});
});

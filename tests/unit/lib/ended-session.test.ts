// @vitest-environment node
import { isRedirect } from '@sveltejs/kit';
import { describe, expect, it, vi } from 'vitest';

const validateSession = vi.hoisted(() => vi.fn());
vi.mock('#lib/server/session.ts', () => ({ validateSession, deleteExpiredSessions: vi.fn() }));
vi.mock('#lib/server/db/index.ts', () => ({ runMigrations: () => new Promise(() => {}) }));
vi.mock('#lib/server/jobs/scheduler.ts', () => ({ initJobScheduler: vi.fn(), stopJobScheduler: vi.fn() }));
vi.mock('#lib/server/monitoring.ts', () => ({ initMonitoring: vi.fn(), captureException: vi.fn() }));

import { handle } from '../../../src/hooks.server';

const EVENT_PAGE = { path: '/staff/events/e1', route: '/(staff)/staff/events/[id]' };

/** A request that carries the cookie of a session, which has ended or not. */
async function request(method: 'GET' | 'POST', page: { path: string; route: string }, { signedIn = false } = {}) {
	validateSession.mockResolvedValue(signedIn ? { id: 'u1', role: 'staff' } : null);
	const url = new URL(page.path, 'https://staff-staging.germinalstudio.co');
	const cookies = { get: () => 'token', set: vi.fn(), delete: vi.fn() };
	const app = vi.fn(async () => new Response('done'));
	const event = { url, route: { id: page.route }, request: new Request(url, { method }), locals: {}, cookies } as any;

	let sentTo: string | null = null;
	try {
		await handle({ event, resolve: app });
	} catch (thrown) {
		if (!isRedirect(thrown)) throw thrown;
		sentTo = thrown.location;
	}
	return { sentTo, reachesTheApp: app.mock.calls.length > 0, cookies };
}

describe('a request that comes after the session has ended', () => {
	it('opens the login page when it is a form of the Staff app, with the way back and the reason', async () => {
		const { sentTo, reachesTheApp } = await request('POST', { ...EVENT_PAGE, path: '/staff/events/e1?/checkIn' });

		const login = new URL(sentTo!, 'https://staff-staging.germinalstudio.co');
		expect(login.pathname).toBe('/login');
		expect(login.searchParams.get('retour')).toBe('/staff/events/e1');
		expect(login.searchParams.has('a-refaire')).toBe(true);
		expect(reachesTheApp).toBe(false);
	});

	it('goes through when it is the sign-in itself', async () => {
		const { sentTo, reachesTheApp } = await request('POST', { path: '/login', route: '/(auth)/login' });

		expect(sentTo).toBeNull();
		expect(reachesTheApp).toBe(true);
	});

	it('leaves the cookie, so that the login page can say that the session has expired', async () => {
		const { cookies, reachesTheApp } = await request('GET', EVENT_PAGE);

		expect(reachesTheApp).toBe(true);
		expect(cookies.delete).not.toHaveBeenCalled();
	});
});

it('a form of the Staff app goes through while the session lasts', async () => {
	const { sentTo, reachesTheApp } = await request('POST', EVENT_PAGE, { signedIn: true });

	expect(sentTo).toBeNull();
	expect(reachesTheApp).toBe(true);
});

// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---------------------------------------------------------------------------
// Mocks
//
// `env` and the cached site-settings read are mocked so the maintenance
// resolver can be exercised across every combination of environment force and
// database toggle — including a failing settings read — without any Postgres.
// ---------------------------------------------------------------------------

const envMock = vi.hoisted(() => ({
	MAINTENANCE_MODE: false,
	USE_MOCK_DATA: false,
}));

const getCachedSiteSettingsMock = vi.hoisted(() => vi.fn());

vi.mock('#lib/server/env.ts', () => ({
	env: envMock,
}));

vi.mock('#lib/server/services/site-settings.ts', () => ({
	getCachedSiteSettings: getCachedSiteSettingsMock,
}));

vi.mock('#lib/server/logger.ts', () => ({
	logger: { error: vi.fn() },
}));

import { getMaintenanceState, isMaintenanceBypassPath, maintenanceResponse } from '../../../src/lib/server/maintenance';

function settingsWith(maintenanceMode: boolean) {
	return { maintenanceMode };
}

describe('getMaintenanceState — env force vs database toggle', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		envMock.MAINTENANCE_MODE = false;
		envMock.USE_MOCK_DATA = false;
	});

	it('env unset + database toggle off → maintenance off', async () => {
		getCachedSiteSettingsMock.mockResolvedValue(settingsWith(false));

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: false, effective: false });
	});

	it('env unset + database toggle on → maintenance on', async () => {
		getCachedSiteSettingsMock.mockResolvedValue(settingsWith(true));

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: false, effective: true });
	});

	it('env true + database toggle off → maintenance forced on, without reading the database', async () => {
		envMock.MAINTENANCE_MODE = true;
		getCachedSiteSettingsMock.mockResolvedValue(settingsWith(false));

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: true, effective: true });
		expect(getCachedSiteSettingsMock).not.toHaveBeenCalled();
	});

	it('env true + database toggle on → maintenance forced on, without reading the database', async () => {
		envMock.MAINTENANCE_MODE = true;
		getCachedSiteSettingsMock.mockResolvedValue(settingsWith(true));

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: true, effective: true });
		expect(getCachedSiteSettingsMock).not.toHaveBeenCalled();
	});

	it('env unset + settings read fails → fails open (maintenance off)', async () => {
		getCachedSiteSettingsMock.mockRejectedValue(new Error('connection refused'));

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: false, effective: false });
	});

	it('env true + settings read would fail → maintenance still forced on (no fail-open)', async () => {
		// The env check happens before any database read, so an unreachable
		// database cannot expose the site.
		envMock.MAINTENANCE_MODE = true;
		getCachedSiteSettingsMock.mockRejectedValue(new Error('connection refused'));

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: true, effective: true });
		expect(getCachedSiteSettingsMock).not.toHaveBeenCalled();
	});

	it('env true + mock-data mode → maintenance forced on even without a database', async () => {
		envMock.MAINTENANCE_MODE = true;
		envMock.USE_MOCK_DATA = true;

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: true, effective: true });
		expect(getCachedSiteSettingsMock).not.toHaveBeenCalled();
	});

	it('env unset + mock-data mode → maintenance off, no database read', async () => {
		envMock.USE_MOCK_DATA = true;

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: false, effective: false });
		expect(getCachedSiteSettingsMock).not.toHaveBeenCalled();
	});

	it('env unset + no settings row → maintenance off', async () => {
		getCachedSiteSettingsMock.mockResolvedValue(null);

		const state = await getMaintenanceState();

		expect(state).toEqual({ forcedByEnv: false, effective: false });
	});
});

describe('isMaintenanceBypassPath — paths reachable during maintenance', () => {
	it('keeps the maintenance page itself reachable', () => {
		expect(isMaintenanceBypassPath('/maintenance')).toBe(true);
	});

	it('keeps the health endpoint reachable (deploy/uptime checks)', () => {
		expect(isMaintenanceBypassPath('/api/health')).toBe(true);
	});

	it('keeps the metrics endpoint reachable (the monitoring agent scrapes it; Caddy refuses it from outside)', () => {
		expect(isMaintenanceBypassPath('/metrics')).toBe(true);
	});

	it('keeps the Stripe webhook reachable (Stripe treats anything but a 2xx as a failed delivery)', () => {
		expect(isMaintenanceBypassPath('/api/webhooks/stripe')).toBe(true);
	});

	it('does not bypass other public paths', () => {
		expect(isMaintenanceBypassPath('/')).toBe(false);
		expect(isMaintenanceBypassPath('/events')).toBe(false);
		expect(isMaintenanceBypassPath('/api/reservations')).toBe(false);
	});
});

describe('isMaintenanceBypassPath — the open routes by their id', () => {
	it('keeps the newsletter unsubscribe and confirmation pages open', () => {
		expect(isMaintenanceBypassPath('/unsubscribe', '/(public)/unsubscribe')).toBe(true);
		expect(isMaintenanceBypassPath('/newsletter/confirm', '/(public)/newsletter/confirm')).toBe(true);
	});

	it('keeps any other public page closed', () => {
		expect(isMaintenanceBypassPath('/events', '/(public)/events')).toBe(false);
	});
});

describe('maintenanceResponse — what the public gets during maintenance', () => {
	const page = () =>
		new Response('<script nonce="abc">dark()</script><link href="./_app/immutable/assets/0.css" rel="stylesheet">', {
			headers: { 'content-type': 'text/html', 'content-security-policy': "default-src 'self'", etag: '"x"' },
		});

	function request(pathname: string, isDataRequest = false) {
		const fetch = vi.fn(async () => page());
		const event = { url: new URL(pathname, 'https://germinalstudio.co'), isDataRequest, fetch };
		return { fetch, response: () => maintenanceResponse(event as never) };
	}

	it('serves the maintenance page as a 503 to retry, never cached', async () => {
		const { fetch, response } = request('/events/123');
		const res = await response();

		expect(fetch).toHaveBeenCalledWith('/maintenance');
		expect(res.status).toBe(503);
		expect(res.headers.get('retry-after')).toBe('3600');
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect(res.headers.get('etag')).toBeNull();
	});

	it('keeps the page’s CSP', async () => {
		const res = await request('/').response();
		expect(res.headers.get('content-security-policy')).toBe("default-src 'self'");
	});

	it('links the assets from the root, so they load at any depth, and sends no script', async () => {
		const res = await request('/events/123').response();
		expect(await res.text()).toBe('<link href="/_app/immutable/assets/0.css" rel="stylesheet">');
	});

	it('answers the API in JSON, without rendering the page', async () => {
		const { fetch, response } = request('/api/reservations');
		const res = await response();

		expect(res.status).toBe(503);
		expect(await res.json()).toEqual({ message: 'Site under maintenance' });
		expect(fetch).not.toHaveBeenCalled();
	});

	it('sends a tab already open (data request) to the maintenance page', async () => {
		await expect(request('/events', true).response()).rejects.toMatchObject({
			status: 302,
			location: '/maintenance',
		});
	});
});

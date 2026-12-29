// @vitest-environment node
/**
 * The language that the server's HTML declares, for each part of the three sites, whatever the
 * browser asks for.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {}, runMigrations: vi.fn(() => new Promise(() => {})) }));
vi.mock('#lib/server/env.ts', () => ({ env: { USE_MOCK_DATA: false }, config: { rateLimit: {} } }));
vi.mock('#lib/server/jobs/scheduler.ts', () => ({ initJobScheduler: vi.fn(), stopJobScheduler: vi.fn() }));
vi.mock('#lib/server/monitoring.ts', () => ({ initMonitoring: vi.fn(), captureException: vi.fn() }));
vi.mock('#lib/server/metrics.ts', () => ({ trackHttpRequest: (_: string, __: string, answer: () => unknown) => answer() }));
vi.mock('#lib/server/maintenance.ts', () => ({
	getMaintenanceState: async () => ({ effective: false }),
	isMaintenanceBypassPath: () => false,
	maintenanceResponse: vi.fn(),
}));

import { handle } from '../../../src/hooks.server';

const APP_HTML = readFileSync(join(process.cwd(), 'src/app.html'), 'utf8');

/** The `lang` of the page that the server sends for this address. */
async function declared(address: string, routeId: string | null, browser: string) {
	const url = new URL(address);
	const response = await handle({
		event: {
			url,
			route: { id: routeId },
			request: new Request(url, { headers: { 'accept-language': browser } }),
			cookies: { get: () => undefined, set: vi.fn() },
			locals: {},
			isDataRequest: false,
		},
		resolve: async (_: unknown, { transformPageChunk }: { transformPageChunk: (chunk: { html: string; done: boolean }) => string }) =>
			new Response(transformPageChunk({ html: APP_HTML, done: true })),
	} as never);
	return /<html lang="([a-z]+)">/.exec(await response.text())?.[1];
}

const ADMIN = 'https://admin.germinalstudio.co';
const STAFF = 'https://staff.germinalstudio.co';
const SITE = 'https://germinalstudio.co';

describe.each(['en-US,en;q=0.9', 'fr-FR,fr;q=0.9'])('the HTML of the server, for a browser in %s', (browser) => {
	it.each([
		['the login page of Admin', `${ADMIN}/login`, '/(auth)/login'],
		['the login page of Staff', `${STAFF}/login`, '/(auth)/login'],
		['« Mot de passe oublié ? »', `${STAFF}/forgot-password`, '/(auth)/forgot-password'],
		['the page of a password link', `${STAFF}/staff/reset-password/abc`, '/(auth)/staff/reset-password/[token]'],
		['the Admin app', `${ADMIN}/admin`, '/(admin)/admin'],
		['the Staff app', `${STAFF}/staff/taches`, '/(staff)/staff/taches'],
		['an address of Admin that no page answers', `${ADMIN}/nothing`, null],
		// The server draws the public site in French, whoever asks: the browser then changes both.
		['the public site', `${SITE}/events`, '/(public)/events'],
	])('is in French: %s', async (_, address, routeId) => {
		expect(await declared(address, routeId, browser)).toBe('fr');
	});

	it.each([
		{ asked: 'en-GB,en;q=0.9,fr;q=0.8', lang: 'en' },
		{ asked: 'fr-FR,fr;q=0.9', lang: 'fr' },
		{ asked: 'de-DE', lang: 'fr' },
	])('follows the visitor on the maintenance page: $asked', async ({ asked, lang }) => {
		expect(await declared(`${SITE}/maintenance`, '/maintenance', asked)).toBe(lang);
	});

});

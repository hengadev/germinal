import { redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { env } from '#lib/server/env.ts';
import { logger } from '#lib/server/logger.ts';
import { getCachedSiteSettings } from '#lib/server/services/site-settings.ts';

/**
 * Maintenance mode resolution.
 *
 * Effective state = environment force OR database toggle.
 *
 * - `MAINTENANCE_MODE=true` forces maintenance on *before any database read*,
 *   so it holds with an empty, fresh or unreachable database, and in
 *   mock-data mode (where there is no database to read from at all).
 * - Any other value (unset, `false`) leaves the database toggle — flipped
 *   from the admin settings page — in charge. If the settings read fails,
 *   maintenance stays off (fail open), as before.
 */

export interface MaintenanceState {
	/** True when MAINTENANCE_MODE=true forces maintenance regardless of the database. */
	forcedByEnv: boolean;
	/** The state the site should run in: env force OR database toggle. */
	effective: boolean;
}

export async function getMaintenanceState(): Promise<MaintenanceState> {
	// Env check first, so a forced state never depends on (or waits for) a
	// database round-trip.
	if (env.MAINTENANCE_MODE) {
		return { forcedByEnv: true, effective: true };
	}

	// In mock-data mode there is no DB to read from, so the database toggle
	// cannot apply; maintenance is off unless forced above.
	if (env.USE_MOCK_DATA) {
		return { forcedByEnv: false, effective: false };
	}

	try {
		const effective = (await getCachedSiteSettings())?.maintenanceMode === true;
		return { forcedByEnv: false, effective };
	} catch (err) {
		logger.error({ err }, '[Maintenance Mode] Failed to read site settings, failing open');
		return { forcedByEnv: false, effective: false };
	}
}

/**
 * Paths that stay reachable while maintenance is on, on any domain. /metrics
 * is scraped by the monitoring agent over the container network; Caddy
 * refuses it from outside (issue 027). The Stripe webhook stays reachable so
 * refunds and disputes handled in the Stripe dashboard still reach the app;
 * Stripe counts any answer but a 2xx as a failed delivery.
 */
const MAINTENANCE_BYPASS_PATHS = new Set(['/maintenance', '/api/health', '/metrics', '/api/webhooks/stripe']);

/**
 * The guests keep their ticket: its page (with its cancellation, which gives the money back),
 * the calendar file that the ticket email links to, and « Retrouver mon billet ». The newsletter
 * unsubscribe and confirmation pages stay open too, so a guest can still leave or confirm. Routes
 * and not addresses, since they hold a token: any other address stays closed, so does every new page.
 */
const OPEN_ROUTES = new Set([
	'/(public)/tickets/[token]',
	'/api/reservations/[token]/cancel',
	'/api/events/[id]/sessions/[sessionId]/calendar.ics',
	'/(public)/find-ticket',
	'/api/tickets/find',
	'/(public)/unsubscribe',
	'/(public)/newsletter/confirm'
]);

export function isMaintenanceBypassPath(pathname: string, routeId: string | null = null): boolean {
	return MAINTENANCE_BYPASS_PATHS.has(pathname) || (routeId !== null && OPEN_ROUTES.has(routeId));
}

/** When crawlers may try again, in seconds. */
const RETRY_AFTER = '3600';

/**
 * The answer to a public request while maintenance is on: the maintenance
 * page at the address asked for, as a 503. That tells search engines to keep
 * the page they know and come back later; a redirect to a `noindex` page, as
 * before, tells them to drop it.
 */
export async function maintenanceResponse(event: RequestEvent): Promise<Response> {
	// A tab already open navigates by data request: send it to the page.
	if (event.isDataRequest) redirect(302, '/maintenance');

	if (event.url.pathname.startsWith('/api/')) {
		return Response.json(
			{ message: 'Site under maintenance' },
			{ status: 503, headers: { 'retry-after': RETRY_AFTER, 'cache-control': 'no-store' } }
		);
	}

	const page = await event.fetch('/maintenance');
	const headers = new Headers(page.headers);
	headers.set('retry-after', RETRY_AFTER);
	headers.set('cache-control', 'no-store');
	// The body changes length below.
	headers.delete('content-length');
	headers.delete('etag');

	const html = (await page.text())
		// SvelteKit links the assets relative to /maintenance; from a deeper
		// address (/events/…) they would not be found.
		.replaceAll('"./_app/', '"/_app/')
		// app.html's dark-mode script is for the back office, and the CSP
		// refuses it here: SvelteKit sends no nonce for a page without its own.
		.replace(/<script[\s\S]*?<\/script>/g, '');
	return new Response(html, { status: 503, headers });
}

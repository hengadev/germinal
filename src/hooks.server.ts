import { redirect } from '@sveltejs/kit';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { waitLocale } from 'svelte-i18n';
import { setupI18n } from '#lib/i18n/index.ts';
import { startupImageLinks } from '#lib/server/startup-images.ts';
import { validateSession, deleteExpiredSessions } from '#lib/server/session.ts';
import { isAdminDomain, isStaffDomain, getCookieDomain, getSessionCookieName, getCsrfCookieName } from '#lib/server/hostname.ts';
import { initJobScheduler, stopJobScheduler } from '#lib/server/jobs/scheduler.ts';
import { runMigrations } from '#lib/server/db/index.ts';
import { initMonitoring, captureException } from '#lib/server/monitoring.ts';
import { logger } from '#lib/server/logger.ts';
import { redactUrl } from '#lib/utils/redaction.ts';
import { trackHttpRequest } from '#lib/server/metrics.ts';
import { generateToken } from '#lib/server/csrf.ts';
import { getMaintenanceState, isMaintenanceBypassPath, maintenanceResponse } from '#lib/server/maintenance.ts';
import { isCrossOriginUnsafeRequest } from '#lib/server/request-origin.ts';

// Initialize monitoring
initMonitoring();

// The same links on every page of an app: built once.
const STARTUP_IMAGE_LINKS = {
	admin: '\n\t\t' + startupImageLinks('admin'),
	staff: '\n\t\t' + startupImageLinks('staff')
};

// Load the texts before the first request. The root layout asks for them only
// once a page renders, so the first page after a start went out as the loading
// logo, with no title, description or text for a search engine to read.
export const init: ServerInit = async () => {
	setupI18n();
	await waitLocale();
};

// Run migrations then initialize job scheduler on startup
if (typeof setInterval !== 'undefined') {
	runMigrations()
		.then(() => initJobScheduler())
		.catch((error) => {
			logger.error({ err: error }, '[Startup] Failed during migrations or job scheduler init');
		});
}

// Graceful shutdown handlers
if (typeof process !== 'undefined') {
	process.on('SIGTERM', async () => {
		logger.info('SIGTERM received, shutting down gracefully...');
		await stopJobScheduler();
		process.exit(0);
	});

	process.on('SIGINT', async () => {
		logger.info('SIGINT received, shutting down gracefully...');
		await stopJobScheduler();
		process.exit(0);
	});
}

const handleRequest: Handle = async ({ event, resolve }) => {
	// Reject cross-origin browser requests with unsafe methods before routing,
	// bodyless ones included (SvelteKit's own check covers form bodies only).
	if (isCrossOriginUnsafeRequest(event.request, event.url)) {
		return new Response('Cross-origin request rejected', { status: 403 });
	}

	// Detect hostname and set domain context
	const hostname = event.url.hostname;
	event.locals.isAdminDomain = isAdminDomain(hostname);
	event.locals.isStaffDomain = isStaffDomain(hostname);
	const cookieDomain = getCookieDomain(hostname) ?? undefined;
	const sessionCookieName = getSessionCookieName(hostname);
	const csrfCookieName = getCsrfCookieName(hostname);

	// Determine the correct PWA icon for iOS based on domain
	const isAdminOrStaff = event.locals.isAdminDomain || event.locals.isStaffDomain;
	const appleTouchIcon = isAdminOrStaff ? '/pwa-admin-192x192.png' : '/pwa-192x192.png';
	// The back office's tabs get the G turned over (ink on paper), so they
	// stand apart from the public site's.
	const favicon = isAdminOrStaff ? '/favicon-admin.ico' : '/favicon.ico';
	const appleTouchTitle = event.locals.isAdminDomain ? 'Germinal Admin' : (event.locals.isStaffDomain ? 'Germinal Staff' : 'Germinal');
	// Ink, like the launch screen and the app's icon: the status bar and the
	// screen an installed app opens on are one colour.
	const themeColor = isAdminOrStaff ? '#171717' : '#ffffff';
	// The installed Admin and Staff apps open on a picture of their launch
	// screen on iPhone and iPad (startup-images.ts).
	const startupImages = event.locals.isAdminDomain
		? STARTUP_IMAGE_LINKS.admin
		: event.locals.isStaffDomain
			? STARTUP_IMAGE_LINKS.staff
			: '';

	// On the admin subdomain (not localhost), redirect bare root to /admin so the auth flow runs
	const isLocalhost = hostname.startsWith('localhost') || hostname.startsWith('127.0.0.1');
	if (event.locals.isAdminDomain && !isLocalhost && event.url.pathname === '/') {
		throw redirect(302, '/admin');
	}

	// On the staff subdomain (not localhost), redirect bare root to /staff so the auth flow runs
	if (event.locals.isStaffDomain && !isLocalhost && event.url.pathname === '/') {
		throw redirect(302, '/staff');
	}

	// Reuse the existing CSRF token from the cookie if present; otherwise generate a new one.
	// Regenerating on every request breaks validation because API calls arrive with the token
	// from the page load, not the newly-generated one for that request.
	const existingCsrfToken = event.cookies.get(csrfCookieName);
	const csrfToken = existingCsrfToken || generateToken();
	event.locals.csrfToken = csrfToken;

	// Store CSRF token in httpOnly cookie for API validation
	if (!existingCsrfToken) {
		event.cookies.set(csrfCookieName, csrfToken, {
			httpOnly: true,
			secure: process.env.NODE_ENV === 'production',
			sameSite: 'strict',
			path: '/',
			domain: cookieDomain
		});
	}

	// Read session cookie
	const sessionId = event.cookies.get(sessionCookieName);

	// Initialize user as null
	event.locals.user = null;

	// If session cookie exists, validate it
	if (sessionId) {
		const user = await validateSession(sessionId);
		if (user) {
			event.locals.user = user;
		} else {
			// Invalid/expired session - clear the cookie with correct domain
			event.cookies.delete(sessionCookieName, {
				path: '/',
				domain: cookieDomain
			});
		}
	}

	const response = await resolve(event, {
		transformPageChunk: ({ html }) => {
			// The domain's own icons, theme colour and home-screen title
			return html
				.replace(
					/<link rel="icon" href="\/favicon\.ico" \/>/,
					`<link rel="icon" href="${favicon}" />`
				)
				.replace(
					/<link rel="apple-touch-icon" href="\/pwa-192x192\.png" \/>/,
					`<link rel="apple-touch-icon" href="${appleTouchIcon}" />${startupImages}`
				)
				.replace(
					/<meta name="theme-color" content="#ffffff" \/>/,
					`<meta name="theme-color" content="${themeColor}" />`
				)
				.replace(
					/<meta name="apple-mobile-web-app-title" content="Germinal" \/>/,
					`<meta name="apple-mobile-web-app-title" content="${appleTouchTitle}" />`
				);
		}
	});

	return response;
};

// Maintenance mode: answer all public (non-admin, non-staff) traffic with the maintenance
// page and block new Guest bookings (API routes included).
// Effective state = MAINTENANCE_MODE env force OR the DB-backed site settings toggle (admin
// settings page). The env force is checked before any database read, so it holds with an
// empty, fresh or unreachable database and in mock-data mode; database reads go through a
// short-lived cache since this runs on every request, and if the read fails the site fails
// open (doesn't go down over a settings-read hiccup) unless the env forces maintenance.
// /maintenance itself, /api/health, /metrics (internal only) and the Stripe webhook stay reachable on every domain.
async function isClosedForMaintenance(url: URL): Promise<boolean> {
	if (isMaintenanceBypassPath(url.pathname) || isAdminDomain(url.hostname) || isStaffDomain(url.hostname)) {
		return false;
	}
	return (await getMaintenanceState()).effective;
}

// Every request is counted and timed for the monitoring agent (/metrics),
// redirects and errors included, under its route id. Maintenance answers are
// left out: their 503s are wanted, and would set off the alert on server errors.
export const handle: Handle = async (input) => {
	if (await isClosedForMaintenance(input.event.url)) return maintenanceResponse(input.event);

	return trackHttpRequest(input.event.request.method, input.event.route.id, async () => handleRequest(input));
};

export const handleError: HandleServerError = (({ kind, error, event }) => {
	// SvelteKit 3 passes every error through here: those thrown with error(),
	// its own (404s) and validation ones keep their status and message, and
	// are no server fault to log or report. Only unexpected errors go on.
	if (kind !== 'unknown') return;

	// Logs are shipped off the server (Loki), so the URL loses its tokens here too
	const url = event?.url?.href ? redactUrl(event.url.href) : undefined;

	// Log to our structured logger
	logger.error({
		err: {
			type: error instanceof Error ? error.name : 'Unknown',
			message: error instanceof Error ? error.message : String(error),
			stack: error instanceof Error ? error.stack : undefined,
		},
		url,
		method: event?.request?.method,
	},
	'Server error occurred'
	);

	// Send to Sentry for production error tracking
	if (error instanceof Error) {
		captureException(error, {
			url,
			method: event?.request?.method,
		});
	}

	return {
		message: 'An unexpected error occurred',
		code: error instanceof Error ? error.name : 'UNKNOWN',
	};
}) satisfies HandleServerError;

import { redirect, fail, error, type Actions } from '@sveltejs/kit';
import { verifyPassword, verifyPasswordForUnknownUser, verifyPasswordMock, getMockCredentials } from '#lib/server/auth.ts';
import { createSession, SESSION_COOKIE_MAX_AGE } from '#lib/server/session.ts';
import { env } from '#lib/server/env.ts';
import { logger } from '#lib/server/logger.ts';
import {
	checkRateLimit,
	loginWaitSeconds,
	resetLoginRateLimit
} from '#lib/server/rate-limit.ts';
import { getCookieDomain, getSessionCookieName } from '#lib/server/hostname.ts';
import { homeOf, redirectHome } from '#lib/server/auth-guards.ts';
import { pageToReturnTo } from '#lib/server/login-return.ts';
import { accountToSignIn } from '#lib/server/services/team-accounts.ts';
import { normaliseEmail } from '#lib/utils/guest-email.ts';
import { tooManyAttempts } from '#lib/utils/login-refusals.ts';
import type { StaffPortalUser } from '#lib/server/services/staff-portal.ts';
import type { PageServerLoad } from './$types';

/** The same of a wrong password and of an address that no account has. */
const WRONG = 'Email ou mot de passe incorrect.';

// The page they had asked for, or the home page of their app
async function letIn(user: StaffPortalUser, url: URL): Promise<never> {
	const page = await pageToReturnTo(url, user);
	if (page) throw redirect(302, page);
	redirectHome(user.role, url);
}

// Let people in if already logged in
export const load: PageServerLoad = async ({ locals, url, cookies, getClientAddress }) => {
	// SECURITY: Login only accessible from admin or staff subdomain
	if (!locals.isAdminDomain && !locals.isStaffDomain) {
		throw error(404, 'Not Found');
	}

	// A deactivated account opens no app: it stays here.
	if (locals.user && homeOf(locals.user.role, url.hostname)) {
		await letIn(locals.user, url);
	}

	const showMockCredentials = env.USE_MOCK_DATA;
	const mockCredentials = showMockCredentials ? getMockCredentials() : [];

	return {
		isAdminDomain: locals.isAdminDomain,
		showMockCredentials,
		mockCredentials,
		// An action sent after the session had ended leads here, and recorded nothing.
		notSaved: url.searchParams.has('a-refaire'),
		// Signing out removes the cookie: one is left here only when its session has ended.
		sessionExpired: !locals.user && Boolean(cookies.get(getSessionCookieName(url.hostname))),
		// The wait of this connection, for a page that is loaded again or opened beside another.
		wait: await loginWaitSeconds(getClientAddress()),
		csrfToken: locals.csrfToken
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress, locals, url }) => {
		// SECURITY: Login only accessible from admin or staff subdomain
		if (!locals.isAdminDomain && !locals.isStaffDomain) {
			throw error(404, 'Not Found');
		}

		// Get client IP for rate limiting
		const ip = getClientAddress();
		const cookieDomain = getCookieDomain(url.hostname);
		const sessionCookieName = getSessionCookieName(url.hostname);

		// Rate limit: login allows 5 attempts per 15 minutes per client IP;
		// a successful login resets only this counter.
		const decision = await checkRateLimit('login', ip);
		if (decision.status === 'unavailable') {
			logger.error('Rate limiter unavailable, rejecting login attempt');
			return fail(503, {
				error: 'Service temporairement indisponible. Veuillez réessayer dans un instant.'
			});
		}
		if (decision.status === 'denied') {
			const { retryAfterSeconds } = decision;
			return fail(429, { error: tooManyAttempts(retryAfterSeconds), retryAfterSeconds });
		}

		const formData = await request.formData();
		const typed = formData.get('email');
		const password = formData.get('password');

		// Validate input
		const email = typeof typed === 'string' ? normaliseEmail(typed) : null;
		if (typeof typed !== 'string' || !email) {
			return fail(400, { error: "L'email est requis" });
		}

		if (!password || typeof password !== 'string') {
			return fail(400, { error: 'Le mot de passe est requis' });
		}

		if (env.USE_MOCK_DATA) {
			const role = await verifyPasswordMock(email, password);

			if (!role) {
				return fail(400, { error: WRONG });
			}

			// Reset only the login rate-limit counter on success.
			await resetLoginRateLimit(ip);

			const session = await createSession(email, role);

			cookies.set(sessionCookieName, session.id, {
				path: '/',
				domain: cookieDomain ?? undefined,
				httpOnly: true,
				sameSite: 'lax',
				secure: true,
				maxAge: SESSION_COOKIE_MAX_AGE
			});

			redirectHome(role, url);
		}

		// Database mode: verify against database
		const user = await accountToSignIn(typed);

		// Verify password. An unknown email still runs one verification (against
		// a dummy hash) and gets the same error, so neither the answer nor its
		// timing tells whether the email exists.
		const validPassword = user
			? await verifyPassword(user.passwordHash, password)
			: await verifyPasswordForUnknownUser(password);

		if (!user || !validPassword) {
			return fail(400, { error: WRONG });
		}

		// Said only after the right password: a stranger learns nothing from it.
		if (!homeOf(user.role, url.hostname)) {
			return fail(403, {
				error: 'Ce compte est désactivé. Adressez-vous à un administrateur.',
				deactivated: true
			});
		}

		// Reset only the login rate-limit counter on success
		await resetLoginRateLimit(ip);

		// Create session
		const session = await createSession(user.id);

		// Set secure cookie with subdomain support
		cookies.set(sessionCookieName, session.id, {
			path: '/',
			domain: cookieDomain ?? undefined,
			httpOnly: true,
			sameSite: 'lax',
			secure: true,
			maxAge: SESSION_COOKIE_MAX_AGE
		});

		await letIn(user, url);
	}
};

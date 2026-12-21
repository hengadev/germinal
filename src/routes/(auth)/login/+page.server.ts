import { redirect, fail, error, type Actions } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { verifyPassword, verifyPasswordForUnknownUser, verifyPasswordMock, getMockCredentials } from '#lib/server/auth.ts';
import { createSession } from '#lib/server/session.ts';
import { env } from '#lib/server/env.ts';
import { logger } from '#lib/server/logger.ts';
import {
	checkRateLimit,
	resetLoginRateLimit
} from '#lib/server/rate-limit.ts';
import { getCookieDomain, getSessionCookieName } from '#lib/server/hostname.ts';
import type { PageServerLoad } from './$types';

// Where a signed-in user lands. On the staff subdomain everyone goes to the
// Staff portal: /admin only exists on the admin subdomain, so sending an
// Admin there would 404. Localhost serves both, so the role decides.
function landingPath(role: string, locals: App.Locals): '/staff' | '/admin' {
	if (locals.isStaffDomain && !locals.isAdminDomain) return '/staff';
	return role === 'staff' ? '/staff' : '/admin';
}

// Redirect to the user's landing page if already logged in
export const load: PageServerLoad = async ({ locals }) => {
	// SECURITY: Login only accessible from admin or staff subdomain
	if (!locals.isAdminDomain && !locals.isStaffDomain) {
		throw error(404, 'Not Found');
	}

	if (locals.user) {
		throw redirect(302, landingPath(locals.user.role, locals));
	}

	const showMockCredentials = env.USE_MOCK_DATA;
	const mockCredentials = showMockCredentials ? getMockCredentials() : [];

	return {
		isAdminDomain: locals.isAdminDomain,
		showMockCredentials,
		mockCredentials,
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
			return fail(429, {
				error: `Trop de tentatives de connexion. Réessayez dans ${decision.retryAfterSeconds} secondes.`,
				rateLimited: true
			});
		}

		const formData = await request.formData();
		const email = formData.get('email');
		const password = formData.get('password');

		// Validate input
		if (!email || typeof email !== 'string') {
			return fail(400, { error: "L'email est requis" });
		}

		if (!password || typeof password !== 'string') {
			return fail(400, { error: 'Le mot de passe est requis' });
		}

		if (env.USE_MOCK_DATA) {
			const role = await verifyPasswordMock(email, password);

			if (!role) {
				return fail(400, { error: "Email ou mot de passe invalide" });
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
				maxAge: 60 * 60 * 24 * 7
			});

			throw redirect(302, landingPath(role, locals));
		}

		// Database mode: verify against database
		const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

		// Verify password. An unknown email still runs one verification (against
		// a dummy hash) and gets the same error, so neither the answer nor its
		// timing tells whether the email exists.
		const validPassword = user
			? await verifyPassword(user.passwordHash, password)
			: await verifyPasswordForUnknownUser(password);

		if (!user || !validPassword) {
			return fail(400, { error: 'Invalid email or password' });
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
			maxAge: 60 * 60 * 24 * 7 // 7 days
		});

		throw redirect(302, landingPath(user.role, locals));
	}
};

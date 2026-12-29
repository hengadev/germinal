import { redirect } from '@sveltejs/kit';
import { deleteSession } from '#lib/server/session.ts';
import { getCookieDomain, getSessionCookieName, getSignedInCookieName } from '#lib/server/hostname.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies, url }) => {
	const sessionCookieName = getSessionCookieName(url.hostname);
	const sessionId = cookies.get(sessionCookieName);

	// Delete session from database
	if (sessionId) {
		await deleteSession(sessionId);
	}

	// Clear session cookie with correct domain
	const cookieDomain = getCookieDomain(url.hostname);
	cookies.delete(sessionCookieName, {
		path: '/',
		domain: cookieDomain ?? undefined
	});
	// Without it, « Retour » shows none of the pages that the browser kept.
	cookies.delete(getSignedInCookieName(url.hostname), {
		path: '/',
		domain: cookieDomain ?? undefined
	});

	// The login of the app they were using: each has its own, at the same path.
	throw redirect(302, '/login');
};

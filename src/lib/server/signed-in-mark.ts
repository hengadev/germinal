/**
 * Who is signed in on this browser, in a cookie that a script can read. A page of the Admin or
 * Staff app names it (root layout). One that the browser kept shows nothing once the cookie is
 * gone, or names someone else (app.html). Signing out removes it.
 *
 * Not `Clear-Site-Data: "cache"`: Chrome holds the answer until its cache is emptied, which
 * can take seconds. Nor `no-store`: the browser could no longer give back a text typed before
 * a crash.
 */
import type { Cookies } from '@sveltejs/kit';
import { getCookieDomain, getSignedInCookieName } from './hostname.ts';
import { SESSION_COOKIE_MAX_AGE } from './session.ts';

/** The cookie as a script finds it. */
export const signedInMark = (url: URL, userId: string) =>
	`${getSignedInCookieName(url.hostname)}=${encodeURIComponent(userId)}`;

/** Leaves the cookie, and returns it as a script finds it: what the page names. */
export function markSignedIn(cookies: Cookies, url: URL, userId: string): string {
	const { hostname, protocol } = url;
	const name = getSignedInCookieName(hostname);
	// Only when it differs: a request that left before a sign-out, answered after it, must not
	// bring the cookie back.
	if (cookies.get(name) !== userId) {
		cookies.set(name, userId, {
			path: '/',
			domain: getCookieDomain(hostname) ?? undefined,
			httpOnly: false,
			sameSite: 'lax',
			// Over http, a script may not find a `Secure` cookie: the page would be read again
			// and again. There is no secret in it.
			secure: protocol === 'https:',
			maxAge: SESSION_COOKIE_MAX_AGE
		});
	}
	return signedInMark(url, userId);
}

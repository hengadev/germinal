/**
 * The server side of the password form (`PasswordForm.svelte`), the same for
 * the two apps: « Changer le mot de passe », and the page that a link by email opens.
 */
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { env } from '#lib/server/env.ts';
import { hashPassword, verifyPassword, verifyPasswordMock } from '#lib/server/auth.ts';
import { getSessionCookieName } from '#lib/server/hostname.ts';
import { loginFor } from '#lib/server/login-return.ts';
import { useLink, whatLinkOpens } from '#lib/server/services/team-accounts.ts';
import { revokeUserSessions } from '#lib/server/session.ts';
import { LINK_LASTS } from '#lib/utils/password-links.ts';
import { passwordProblems, type PasswordProblems } from '#lib/utils/password-rules.ts';

const refuse = (problems: PasswordProblems) => fail(400, { problems });

async function read(request: Request) {
	const form = await request.formData();
	const text = (name: string) => {
		const value = form.get(name);
		return typeof value === 'string' ? value : '';
	};
	return {
		currentPassword: text('currentPassword'),
		newPassword: text('newPassword'),
		confirmPassword: text('confirmPassword'),
	};
}

/** Someone signed in changes their password: their other sessions end, this one stays open. */
export async function changePassword({ request, locals, cookies, url }: RequestEvent) {
	if (!locals.user) throw redirect(303, loginFor(url, { notSaved: true }));

	const typed = await read(request);
	const problems = passwordProblems(typed);
	if (Object.keys(problems).length > 0) return refuse(problems);

	const wrong = { currentPassword: 'Le mot de passe actuel n’est pas le bon.' };

	if (env.USE_MOCK_DATA) {
		if (!(await verifyPasswordMock(locals.user.email, typed.currentPassword))) return refuse(wrong);
		return { success: true, message: 'Mot de passe mis à jour (mode démo – non persisté).' };
	}

	const [user] = await db.select().from(users).where(eq(users.id, locals.user.id)).limit(1);
	if (!user || !(await verifyPassword(user.passwordHash, typed.currentPassword))) return refuse(wrong);

	await db
		.update(users)
		.set({
			passwordHash: await hashPassword(typed.newPassword),
			// An invitation, or a link asked for before, is of no use any more.
			passwordResetToken: null,
			passwordResetExpires: null,
			updatedAt: new Date(),
		})
		.where(eq(users.id, user.id));
	await revokeUserSessions(user.id, { except: cookies.get(getSessionCookieName(url.hostname)) });

	return { success: true, message: 'Mot de passe mis à jour.' };
}

/** What the page of a link shows: whether it works, and for how long such a link does. */
export async function linkPage(token: string): Promise<{ valid: boolean; lasts?: string }> {
	const kind = await whatLinkOpens(token);
	return kind ? { valid: true, lasts: LINK_LASTS[kind].said } : { valid: false };
}

/** The password chosen on the page of a link: the link is used up, and every session of the account ends. */
export async function choosePassword({ request, params }: RequestEvent<{ token: string }>) {
	const { newPassword, confirmPassword } = await read(request);
	const problems = passwordProblems({ newPassword, confirmPassword });
	if (Object.keys(problems).length > 0) return refuse(problems);

	// Read first: a link that does not work costs no hash.
	const works = (await whatLinkOpens(params.token)) !== null && (await useLink(params.token, await hashPassword(newPassword)));
	return works ? { success: true } : fail(410, { expired: true });
}

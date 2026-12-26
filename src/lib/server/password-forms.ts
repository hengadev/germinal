/**
 * The server side of the password form (`PasswordForm.svelte`), the same for
 * the two apps: « Changer le mot de passe », and the page that a link by email opens.
 */
import { fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { and, eq, gt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { env } from '#lib/server/env.ts';
import { hashPassword, verifyPassword, verifyPasswordMock } from '#lib/server/auth.ts';
import { getSessionCookieName } from '#lib/server/hostname.ts';
import { loginFor } from '#lib/server/login-return.ts';
import { revokeUserSessions } from '#lib/server/session.ts';
import { hashResetToken } from '#lib/server/utils/password.ts';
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
		.set({ passwordHash: await hashPassword(typed.newPassword), updatedAt: new Date() })
		.where(eq(users.id, user.id));
	await revokeUserSessions(user.id, { except: cookies.get(getSessionCookieName(url.hostname)) });

	return { success: true, message: 'Mot de passe mis à jour.' };
}

/** The account that a link was sent to, as long as the link works. */
async function accountOf(token: string) {
	const [user] = await db
		.select()
		.from(users)
		.where(and(eq(users.passwordResetToken, hashResetToken(token)), gt(users.passwordResetExpires, new Date())))
		.limit(1);
	return user;
}

/** Whether the link that opens the page still works. Opening it does not use it up. */
export async function linkWorks(token: string): Promise<boolean> {
	return (await accountOf(token)) !== undefined;
}

/** The password chosen on the page of a link: the link is used up, and every session of the account ends. */
export async function choosePassword({ request, params }: RequestEvent<{ token: string }>) {
	const { newPassword, confirmPassword } = await read(request);
	const problems = passwordProblems({ newPassword, confirmPassword });
	if (Object.keys(problems).length > 0) return refuse(problems);

	const user = await accountOf(params.token);
	if (!user) return fail(410, { expired: true });

	await db
		.update(users)
		.set({
			passwordHash: await hashPassword(newPassword),
			passwordResetToken: null,
			passwordResetExpires: null,
			updatedAt: new Date(),
		})
		.where(eq(users.id, user.id));
	await revokeUserSessions(user.id);

	return { success: true };
}

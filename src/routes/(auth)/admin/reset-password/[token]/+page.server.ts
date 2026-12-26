import type { PageServerLoad, Actions } from './$types';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { eq, and, gt } from 'drizzle-orm';
import { hashPassword } from '#lib/server/auth.ts';
import { hashResetToken } from '#lib/server/utils/password.ts';
import { revokeUserSessions } from '#lib/server/session.ts';
import { getAdminUrl } from '#lib/server/hostname.ts';

export const load: PageServerLoad = async ({ params, url, locals }) => {
    const { token } = params;
    // This page opens on every address of Germinal, the login only on those of the apps.
    const loginUrl = `${getAdminUrl(url.hostname)}/login`;

    // Verify token exists and is not expired
    const [user] = await db
        .select({
            id: users.id,
            email: users.email,
            firstName: users.firstName,
            lastName: users.lastName,
        })
        .from(users)
        .where(
            and(
                eq(users.passwordResetToken, hashResetToken(token)),
                gt(users.passwordResetExpires!, new Date())
            )
        )
        .limit(1);

    if (!user) {
        return {
            valid: false,
            loginUrl,
            csrfToken: locals.csrfToken,
        };
    }

    return {
        valid: true,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        loginUrl,
        csrfToken: locals.csrfToken,
    };
};

export const actions: Actions = {
    default: async ({ request, params }) => {
        const { token } = params;
        const formData = await request.formData();
        const newPassword = formData.get('newPassword');
        const confirmPassword = formData.get('confirmPassword');

        // Validate passwords
        if (!newPassword || typeof newPassword !== 'string') {
            return { error: 'Le mot de passe est requis' };
        }

        if (newPassword.length < 8) {
            return { error: 'Le mot de passe doit contenir au moins 8 caractères' };
        }

        if (newPassword !== confirmPassword) {
            return { error: 'Les mots de passe ne correspondent pas' };
        }

        // Verify token is still valid
        const [user] = await db
            .select()
            .from(users)
            .where(
                and(
                    eq(users.passwordResetToken, hashResetToken(token)),
                    gt(users.passwordResetExpires!, new Date())
                )
            )
            .limit(1);

        if (!user) {
            return { error: 'Ce lien a expiré ou est invalide. Veuillez contacter un autre administrateur.' };
        }

        // Hash new password and update user
        const passwordHash = await hashPassword(newPassword);

        await db
            .update(users)
            .set({
                passwordHash,
                passwordResetToken: null,
                passwordResetExpires: null,
                updatedAt: new Date(),
            })
            .where(eq(users.id, user.id));

        // A completed reset ends every login session of the user.
        await revokeUserSessions(user.id);

        // Redirect to success state (same page but with success flag)
        return { success: 'Mot de passe défini avec succès' };
    },
};

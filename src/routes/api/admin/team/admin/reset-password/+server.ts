import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import { generateResetToken, getResetExpiration, hashResetToken } from '#lib/server/utils/password.ts';

// POST /api/admin/team/admin/reset-password - Send an admin a new link to choose their password
export const POST: RequestHandler = async ({ locals, request }) => {
    requireAdmin(locals);

    try {
        const { adminId } = await request.json();
        if (!adminId || typeof adminId !== 'string') {
            return Response.json({ error: 'Compte admin introuvable' }, { status: 400 });
        }

        // The new link takes the place of the last one, used or not. The password stays the same until it is used.
        const resetToken = generateResetToken();
        const [admin] = await db
            .update(users)
            .set({
                passwordResetToken: hashResetToken(resetToken),
                passwordResetExpires: getResetExpiration(24), // 24 hours
                updatedAt: new Date(),
            })
            .where(and(eq(users.id, adminId), eq(users.role, 'admin')))
            .returning({ email: users.email });

        if (!admin) {
            return Response.json({ error: 'Compte admin introuvable' }, { status: 404 });
        }

        // Awaited: the answer says that the email has left.
        const { sendAdminPasswordResetEmail } = await import('#lib/server/services/email.ts');
        await sendAdminPasswordResetEmail({ email: admin.email, resetToken });

        return Response.json({ success: `Un email est parti à ${admin.email}` });
    } catch (error) {
        console.error('Failed to send admin password reset:', error);
        return Response.json({ error: 'Le lien n’a pas pu être envoyé. Réessayez.' }, { status: 500 });
    }
};

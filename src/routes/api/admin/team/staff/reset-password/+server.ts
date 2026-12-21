import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { isAppError } from '#lib/server/errors.ts';
import { generateResetToken, getResetExpiration, hashResetToken } from '#lib/server/utils/password.ts';

// POST /api/admin/team/staff/reset-password - Send password reset email to staff
export const POST: RequestHandler = async ({ locals, request }) => {
    requireAdmin(locals);

    try {
        const body = await request.json();
        const staffId = body.staffId;

        if (!staffId || typeof staffId !== 'string') {
            return Response.json({ error: 'Staff ID is required' }, { status: 400 });
        }

        // Check if user exists and is staff
        const [user] = await db
            .select()
            .from(users)
            .where(eq(users.id, staffId))
            .limit(1);

        if (!user) {
            return Response.json({ error: 'User not found' }, { status: 404 });
        }

        if (user.role !== 'staff') {
            return Response.json({ error: 'User is not a staff member' }, { status: 400 });
        }

        // Generate reset token
        const resetToken = generateResetToken();
        const resetExpires = getResetExpiration(24); // 24 hours

        // Update user with reset token
        await db
            .update(users)
            .set({
                passwordResetToken: hashResetToken(resetToken),
                passwordResetExpires: resetExpires,
                updatedAt: new Date(),
            })
            .where(eq(users.id, staffId));

        // Send password reset email (non-blocking)
        const { sendStaffPasswordResetEmail } = await import('#lib/server/services/email.ts');
        sendStaffPasswordResetEmail({
            email: user.email,
            resetToken,
        }).catch(err => {
            console.error('Failed to send staff password reset email:', err);
            // Don't fail the request if email fails
        });

        return Response.json({ success: `Email de réinitialisation envoyé à ${user.email}` });
    } catch (error) {
        console.error('Failed to send password reset:', error);
        return Response.json({ error: isAppError(error) ? error.message : 'Failed to send password reset' }, { status: 500 });
    }
};

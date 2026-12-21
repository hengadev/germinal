import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { isAppError } from '#lib/server/errors.ts';
import { revokeUserSessions } from '#lib/server/session.ts';

// POST /api/admin/team/staff/deactivate - Deactivate a staff member
export const POST: RequestHandler = async ({ locals, request }) => {
    requireAdmin(locals);

    try {
        const formData = await request.formData();
        const staffId = formData.get('staffId');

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

        // Change role to 'user' to deactivate staff access
        await db
            .update(users)
            .set({
                role: 'user',
                deactivatedAt: new Date(),
                updatedAt: new Date(),
            })
            .where(eq(users.id, staffId));

        // A deactivated account keeps no login session.
        await revokeUserSessions(staffId);

        return Response.json({ success: `Staff member ${user.email} has been deactivated` });
    } catch (error) {
        console.error('Failed to deactivate staff:', error);
        return Response.json({ error: isAppError(error) ? error.message : 'Failed to deactivate staff' }, { status: 500 });
    }
};

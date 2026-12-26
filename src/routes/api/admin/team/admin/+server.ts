import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { hashPassword } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { eq, sql } from 'drizzle-orm';
import { isAppError } from '#lib/server/errors.ts';

// GET /api/admin/team/admin - Get all admin users
export const GET: RequestHandler = async ({ locals }) => {
    requireAdmin(locals);

    try {
        const admins = await db
            .select({
                id: users.id,
                email: users.email,
                firstName: users.firstName,
                lastName: users.lastName,
                phone: users.phone,
                role: users.role,
                createdAt: users.createdAt,
                // The last password link sent to them, while it has not been used. Never the link itself.
                passwordLink: sql<'waiting' | 'expired' | null>`case
                    when ${users.passwordResetToken} is null then null
                    when ${users.passwordResetExpires} > now() then 'waiting'
                    else 'expired' end`,
            })
            .from(users)
            .where(eq(users.role, 'admin'));

        return Response.json(admins);
    } catch (error) {
        console.error('Failed to load admins:', error);
        return Response.json({ error: isAppError(error) ? error.message : 'Failed to load admins' }, { status: 500 });
    }
};

// POST /api/admin/team/admin - Create a new admin user
export const POST: RequestHandler = async ({ locals, request }) => {
    requireAdmin(locals);

    try {
        const formData = await request.formData();
        const firstName = formData.get('firstName');
        const lastName = formData.get('lastName');
        const email = formData.get('email');
        const phone = formData.get('phone');
        const password = formData.get('password');

        // Validate firstName
        if (!firstName || typeof firstName !== 'string' || firstName.length < 1 || firstName.length > 100) {
            return Response.json({ error: 'First name is required and must be 1-100 characters' }, { status: 400 });
        }

        // Validate lastName
        if (!lastName || typeof lastName !== 'string' || lastName.length < 1 || lastName.length > 100) {
            return Response.json({ error: 'Last name is required and must be 1-100 characters' }, { status: 400 });
        }

        if (!email || typeof email !== 'string') {
            return Response.json({ error: 'Email is required' }, { status: 400 });
        }

        if (!password || typeof password !== 'string') {
            return Response.json({ error: 'Password is required' }, { status: 400 });
        }

        if (password.length < 8) {
            return Response.json({ error: 'Password must be at least 8 characters' }, { status: 400 });
        }

        if (email.includes('germinal.com')) {
            return Response.json({ error: 'Email cannot contain "germinal.com"' }, { status: 400 });
        }

        // Validate phone (optional, max 50 chars)
        if (phone && typeof phone === 'string' && phone.length > 50) {
            return Response.json({ error: 'Phone number must be 50 characters or less' }, { status: 400 });
        }

        // Check if user already exists
        const [existing] = await db
            .select()
            .from(users)
            .where(eq(users.email, email))
            .limit(1);

        if (existing) {
            return Response.json({ error: 'User with this email already exists' }, { status: 400 });
        }

        // Hash password
        const passwordHash = await hashPassword(password);

        // Generate reset token for invite
        const { generateResetToken, getResetExpiration, hashResetToken } = await import('#lib/server/utils/password.ts');
        const resetToken = generateResetToken();
        const resetExpires = getResetExpiration(24); // 24 hours

        // Create admin user with reset token
        const [newUser] = await db
            .insert(users)
            .values({
                firstName,
                lastName,
                email,
                phone: phone?.toString() || null,
                passwordHash,
                passwordResetToken: hashResetToken(resetToken),
                passwordResetExpires: resetExpires,
                role: 'admin',
            })
            .returning();

        // Send invite email (non-blocking)
        const { sendAdminInviteEmail } = await import('#lib/server/services/email.ts');
        sendAdminInviteEmail({
            firstName: newUser.firstName,
            lastName: newUser.lastName,
            email: newUser.email,
            resetToken,
        }).catch(err => {
            console.error('Failed to send admin invite email:', err);
            // Don't fail the request if email fails
        });

        return Response.json({
            success: `Admin account created for ${firstName} ${lastName}. An invitation has been sent via email.`,
            user: {
                id: newUser.id,
                email: newUser.email,
                firstName: newUser.firstName,
                lastName: newUser.lastName,
                phone: newUser.phone,
                role: newUser.role,
            }
        }, { status: 201 });
    } catch (error) {
        console.error('Failed to create admin:', error);
        return Response.json({ error: isAppError(error) ? error.message : 'Failed to create admin' }, { status: 500 });
    }
};

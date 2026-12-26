import type { RequestHandler } from './$types';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { hashPassword } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { users } from '#lib/server/db/schema.ts';
import { eq } from 'drizzle-orm';
import { isAppError } from '#lib/server/errors.ts';
import { phoneProblem, readablePhone, textablePhone } from '#lib/utils/phone.ts';

// GET /api/admin/team/staff - Get all staff users
export const GET: RequestHandler = async ({ locals }) => {
    requireAdmin(locals);

    try {
        const staff = await db
            .select({
                id: users.id,
                email: users.email,
                firstName: users.firstName,
                lastName: users.lastName,
                phone: users.phone,
                role: users.role,
                createdAt: users.createdAt,
            })
            .from(users)
            .where(eq(users.role, 'staff'));

        return Response.json(staff);
    } catch (error) {
        console.error('Failed to load staff:', error);
        return Response.json({ error: isAppError(error) ? error.message : 'Failed to load staff' }, { status: 500 });
    }
};

// POST /api/admin/team/staff - Create a new staff user
export const POST: RequestHandler = async ({ locals, request }) => {
    requireAdmin(locals);

    try {
        const formData = await request.formData();
        const firstName = formData.get('firstName');
        const lastName = formData.get('lastName');
        const email = formData.get('email');
        const phone = formData.get('phone');
        const password = formData.get('password');
        const inviteMethod = formData.get('inviteMethod'); // 'email' or 'sms'

        // Validate firstName
        if (!firstName || typeof firstName !== 'string' || firstName.length < 1 || firstName.length > 100) {
            return Response.json({ error: 'Le prénom est requis (1-100 caractères)' }, { status: 400 });
        }

        // Validate lastName
        if (!lastName || typeof lastName !== 'string' || lastName.length < 1 || lastName.length > 100) {
            return Response.json({ error: 'Le nom est requis (1-100 caractères)' }, { status: 400 });
        }

        if (!email || typeof email !== 'string') {
            return Response.json({ error: 'L’email est requis' }, { status: 400 });
        }

        if (!password || typeof password !== 'string') {
            return Response.json({ error: 'Le mot de passe est requis' }, { status: 400 });
        }

        if (password.length < 8) {
            return Response.json({ error: 'Le mot de passe doit contenir au moins 8 caractères' }, { status: 400 });
        }

        if (email.includes('germinal.com')) {
            return Response.json({ error: 'L’email ne peut pas contenir « germinal.com »' }, { status: 400 });
        }

        // Validate invite method
        const validInviteMethods = ['email', 'sms'];
        const method = inviteMethod?.toString() || 'email';
        if (!validInviteMethods.includes(method)) {
            return Response.json({ error: 'Choisissez « Email » ou « SMS »' }, { status: 400 });
        }

        // Optional for an invitation by email. By SMS, a mobile.
        const wrongPhone = phoneProblem(phone?.toString() ?? '', method === 'sms');
        if (wrongPhone) {
            return Response.json({ error: wrongPhone }, { status: 400 });
        }

        // Check if user already exists
        const [existing] = await db
            .select()
            .from(users)
            .where(eq(users.email, email))
            .limit(1);

        if (existing) {
            return Response.json({ error: 'Un compte existe déjà avec cet email' }, { status: 400 });
        }

        // Hash password
        const passwordHash = await hashPassword(password);

        // Generate reset token for invite
        const { generateResetToken, getResetExpiration, hashResetToken } = await import('#lib/server/utils/password.ts');
        const resetToken = generateResetToken();
        const resetExpires = getResetExpiration(24); // 24 hours

        // Create staff user with reset token
        const [newUser] = await db
            .insert(users)
            .values({
                firstName,
                lastName,
                email,
                phone: phone?.toString().trim() || null,
                passwordHash,
                passwordResetToken: hashResetToken(resetToken),
                passwordResetExpires: resetExpires,
                role: 'staff',
            })
            .returning();

        // The answer waits for the text to leave: when it does not, the
        // invitation goes by email, and the admin reads which one it was.
        const mobile = method === 'sms' ? textablePhone(newUser.phone ?? '') : null;
        let texted = false;
        if (mobile) {
            const { isTwilioEnabled, sendStaffInviteSMS } = await import('#lib/server/services/sms.ts');
            texted = isTwilioEnabled() && await sendStaffInviteSMS({ phone: mobile, firstName: newUser.firstName, resetToken })
                .then(() => true, () => false);
        }
        if (!texted) {
            const { sendStaffInviteEmail } = await import('#lib/server/services/email.ts');
            sendStaffInviteEmail({
                firstName: newUser.firstName,
                lastName: newUser.lastName,
                email: newUser.email,
                resetToken,
            }).catch(err => {
                console.error('Failed to send staff invite email:', err);
                // Don't fail the request if email fails
            });
        }

        const name = `${firstName} ${lastName}`;
        return Response.json({
            ...(mobile && !texted
                ? { warning: `Le compte de ${name} est créé, et l’invitation est partie par email à ${email}.` }
                : { success: `Invitation de ${name} envoyée par ${mobile ? `SMS au ${readablePhone(mobile)}` : `email à ${email}`}.` }),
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
        console.error('Failed to create staff:', error);
        return Response.json({ error: isAppError(error) ? error.message : 'Failed to create staff' }, { status: 500 });
    }
};

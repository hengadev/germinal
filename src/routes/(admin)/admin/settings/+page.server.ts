import { fail, error } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';
import { env } from '#lib/server/env.ts';
import { logger } from '#lib/server/logger.ts';
import { requireAdmin } from '#lib/server/auth-guards.ts';
import { senderEmailSchema } from '#lib/server/validators/site-settings.ts';

/** The addresses set on the server: the sender without another one, and where replies go. */
const addresses = () => ({ defaultSender: env.SMTP_FROM_EMAIL, contactEmail: env.CONTACT_EMAIL });

/** The part after the @, which the email service has authorised. */
const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).toLowerCase();

const NOT_SAVED = 'L’enregistrement n’a pas abouti.';

export const load: PageServerLoad = async ({ locals }) => {
    requireAdmin(locals);
    // The env override applies in mock mode too, so it is always surfaced.
    const maintenanceForcedByEnv = env.MAINTENANCE_MODE;

    if (env.USE_MOCK_DATA) {
        return { settings: null, maintenanceForcedByEnv, ...addresses() };
    }

    const { getSiteSettings } = await import('#lib/server/services/site-settings.ts');
    const settings = await getSiteSettings();
    return { settings, maintenanceForcedByEnv, ...addresses() };
};

async function saveSender(senderEmail: string | null, adminId: string) {
    const { getSiteSettings, updateSenderEmail } = await import('#lib/server/services/site-settings.ts');
    const before = (await getSiteSettings())?.senderEmail ?? env.SMTP_FROM_EMAIL;
    const after = senderEmail ?? env.SMTP_FROM_EMAIL;
    await updateSenderEmail(senderEmail);
    if (before === after) return;

    const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
    await recordAuditLog({
        adminId,
        action: 'settings.update',
        entityType: 'settings',
        entityId: 'site_settings',
        // The site's own address, not a person's.
        metadata: { field: 'senderEmail', before, after },
    });
}

export const actions: Actions = {
    uploadHeroImage: async ({ request, locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        const formData = await request.formData();
        const file = formData.get('file') as File | null;

        if (!file || file.size === 0) {
            return fail(400, { error: 'Choisissez un fichier.' });
        }

        if (file.size > env.MAX_FILE_SIZE) {
            return fail(400, { error: `Le fichier dépasse la taille maximale de ${Math.round(env.MAX_FILE_SIZE / 1024 / 1024)} Mo.` });
        }

        if (!env.ALLOWED_IMAGE_TYPES.includes(file.type)) {
            return fail(400, { error: `Ce type de fichier n’est pas accepté (${file.type}).` });
        }

        try {
            const { updateHeroImage } = await import('#lib/server/services/site-settings.ts');
            await updateHeroImage(file);

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'settings.update',
                entityType: 'settings',
                entityId: 'site_settings',
                metadata: { field: 'heroImage' },
            });

            return { success: true };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to upload hero image');
            return fail(500, { error: 'L’envoi du fichier n’a pas abouti.' });
        }
    },

    uploadHeroVideo: async ({ request, locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        const formData = await request.formData();
        const file = formData.get('file') as File | null;

        if (!file || file.size === 0) {
            return fail(400, { error: 'Choisissez un fichier.' });
        }

        if (file.size > env.MAX_FILE_SIZE) {
            return fail(400, { error: `Le fichier dépasse la taille maximale de ${Math.round(env.MAX_FILE_SIZE / 1024 / 1024)} Mo.` });
        }

        if (!env.ALLOWED_VIDEO_TYPES.includes(file.type)) {
            return fail(400, { error: `Ce type de fichier n’est pas accepté (${file.type}).` });
        }

        try {
            const { updateHeroVideo } = await import('#lib/server/services/site-settings.ts');
            await updateHeroVideo(file);

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'settings.update',
                entityType: 'settings',
                entityId: 'site_settings',
                metadata: { field: 'heroVideo' },
            });

            return { success: true };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to upload hero video');
            return fail(500, { error: 'L’envoi du fichier n’a pas abouti.' });
        }
    },

    clearHeroImage: async ({ locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        try {
            const { clearHeroImage } = await import('#lib/server/services/site-settings.ts');
            await clearHeroImage();

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'settings.update',
                entityType: 'settings',
                entityId: 'site_settings',
                metadata: { field: 'heroImage', cleared: true },
            });

            return { success: true };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to clear hero image');
            return fail(500, { error: 'La suppression n’a pas abouti.' });
        }
    },

    clearHeroVideo: async ({ locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        try {
            const { clearHeroVideo } = await import('#lib/server/services/site-settings.ts');
            await clearHeroVideo();

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'settings.update',
                entityType: 'settings',
                entityId: 'site_settings',
                metadata: { field: 'heroVideo', cleared: true },
            });

            return { success: true };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to clear hero video');
            return fail(500, { error: 'La suppression n’a pas abouti.' });
        }
    },

    updateSenderEmail: async ({ request, locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        const formData = await request.formData();
        const validated = senderEmailSchema.safeParse({
            senderEmail: String(formData.get('senderEmail') ?? '').trim(),
        });
        const refused = (status: number, error: string) => fail(status, { error, field: 'senderEmail' });

        if (!validated.success) {
            return refused(400, validated.error.issues[0]?.message ?? 'Adresse email invalide');
        }

        const address = validated.data.senderEmail;
        const domain = domainOf(env.SMTP_FROM_EMAIL);
        if (domainOf(address) !== domain) {
            return refused(400, `Utilisez une adresse en @${domain}. Les autres seraient refusées.`);
        }

        // Kept only once an email has left from it: until then the former one stays.
        const { sendSenderTestEmail } = await import('#lib/server/services/email.ts');
        if (!(await sendSenderTestEmail({ recipient: locals.user!.email, sender: address }))) {
            return refused(502, 'L’email de test n’est pas parti : l’ancienne adresse est gardée.');
        }

        try {
            // The server's own address is no other one: a change of it is then followed.
            await saveSender(address === env.SMTP_FROM_EMAIL.toLowerCase() ? null : address, locals.user!.id);
            return { success: 'Email de test envoyé à votre adresse.' };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to update sender email');
            return fail(500, { error: NOT_SAVED });
        }
    },

    resetSenderEmail: async ({ locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        // No test first: the way back is open even when nothing can be sent.
        try {
            await saveSender(null, locals.user!.id);
            return { success: 'Adresse par défaut rétablie.' };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to reset sender email');
            return fail(500, { error: NOT_SAVED });
        }
    },

    toggleMaintenanceMode: async ({ request, locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        // When the environment forces maintenance, the database toggle has no effect —
        // refuse rather than let the admin think flipping it did something.
        if (env.MAINTENANCE_MODE) {
            return fail(400, { error: 'Les réglages du serveur gardent le site fermé : il ne peut pas être rouvert depuis cette page.' });
        }

        const formData = await request.formData();
        const enabled = formData.get('maintenanceMode') === 'true';

        try {
            const { setMaintenanceMode } = await import('#lib/server/services/site-settings.ts');
            await setMaintenanceMode(enabled);

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'settings.update',
                entityType: 'settings',
                entityId: 'site_settings',
                metadata: { field: 'maintenanceMode', enabled },
            });

            return { success: true };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to toggle maintenance mode');
            return fail(500, { error: NOT_SAVED });
        }
    },

    toggleGiftCards: async ({ request, locals }) => {
        requireAdmin(locals);
        if (env.USE_MOCK_DATA) return fail(400, { error: 'Indisponible avec les données de démonstration.' });

        const formData = await request.formData();
        const enabled = formData.get('giftCardsEnabled') === 'true';

        try {
            const { setGiftCardsEnabled } = await import('#lib/server/services/site-settings.ts');
            await setGiftCardsEnabled(enabled);

            const { recordAuditLog } = await import('#lib/server/services/audit-log.ts');
            await recordAuditLog({
                adminId: locals.user!.id,
                action: 'settings.update',
                entityType: 'settings',
                entityId: 'site_settings',
                metadata: { field: 'giftCardsEnabled', enabled },
            });

            return { success: true };
        } catch (err) {
            logger.error({ err }, '[Settings] Failed to toggle gift cards');
            return fail(500, { error: NOT_SAVED });
        }
    },
};

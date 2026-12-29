import { db } from '../db';
import { siteSettings, media } from '../db/schema';
import { and, eq, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { deleteMedia } from './media';
import { env } from '../env';
import { logger } from '#lib/server/logger.ts';
import { getCached, invalidateCacheTags, CACHE_TAGS } from '../cache';

const SETTINGS_CACHE_KEY = 'site-settings';
const SETTINGS_CACHE_TTL_MS = 30 * 1000; // 30 seconds

export async function getSiteSettings() {
    const row = await db.query.siteSettings.findFirst({
        with: {
            heroImage: true,
            heroVideo: true,
        },
    });
    return row ?? null;
}

/**
 * Cached read of site settings, intended for high-frequency call sites (e.g. hooks.server.ts,
 * which runs on every request) where hitting Postgres per-request would be wasteful.
 * Invalidated by invalidateCacheTags([CACHE_TAGS.SETTINGS]) whenever settings are mutated.
 */
export async function getCachedSiteSettings() {
    return getCached(SETTINGS_CACHE_KEY, getSiteSettings, {
        ttl: SETTINGS_CACHE_TTL_MS,
        tags: [CACHE_TAGS.SETTINGS],
    });
}

async function getOrCreateSettings() {
    const existing = await db.select().from(siteSettings).where(eq(siteSettings.id, 1)).limit(1);
    if (existing.length > 0) return existing[0];
    const [row] = await db.insert(siteSettings).values({ id: 1 }).returning();
    return row;
}

/**
 * Makes a file that has arrived the home page's photo or video. The former file leaves the
 * storage once the new one is saved. Null when the file is gone, or is not one for this place;
 * `changed` is false when it was the home page's already.
 */
export async function setHeroMedia(
    siteRole: 'hero_image' | 'hero_video',
    mediaId: string
): Promise<{ changed: boolean } | null> {
    const [found] = await db.select().from(media).where(eq(media.id, mediaId)).limit(1);
    const type = siteRole === 'hero_image' ? 'image' : 'video';
    if (!found || found.type !== type || found.eventId || found.talentId || (found.siteRole && found.siteRole !== siteRole)) {
        return null;
    }

    const column = siteRole === 'hero_image' ? 'heroImageId' : 'heroVideoId';
    const current = await getOrCreateSettings();

    await db.update(media).set({ siteRole }).where(eq(media.id, mediaId));
    const changed = await db.update(siteSettings)
        .set({ [column]: mediaId, updatedAt: new Date() })
        .where(and(eq(siteSettings.id, 1), or(isNull(siteSettings[column]), ne(siteSettings[column], mediaId))))
        .returning({ id: siteSettings.id });
    invalidateCacheTags([CACHE_TAGS.SETTINGS]);

    const former = current[column];
    if (former && former !== mediaId) {
        try {
            await deleteMedia(former);
        } catch (err) {
            logger.warn({ err }, '[SiteSettings] Failed to delete the former home page file');
        }
    }
    return { changed: changed.length > 0 };
}

/** False when there was none to take away. */
export async function clearHeroImage(): Promise<boolean> {
    const current = await getOrCreateSettings();

    const changed = await db.update(siteSettings)
        .set({ heroImageId: null, updatedAt: new Date() })
        .where(and(eq(siteSettings.id, 1), isNotNull(siteSettings.heroImageId)))
        .returning({ id: siteSettings.id });
    invalidateCacheTags([CACHE_TAGS.SETTINGS]);

    if (current.heroImageId) {
        try {
            await deleteMedia(current.heroImageId);
        } catch (err) {
            logger.warn({ err }, '[SiteSettings] Failed to delete hero image on clear');
        }
    }
    return changed.length > 0;
}

/** False when there was none to take away. */
export async function clearHeroVideo(): Promise<boolean> {
    const current = await getOrCreateSettings();

    const changed = await db.update(siteSettings)
        .set({ heroVideoId: null, updatedAt: new Date() })
        .where(and(eq(siteSettings.id, 1), isNotNull(siteSettings.heroVideoId)))
        .returning({ id: siteSettings.id });
    invalidateCacheTags([CACHE_TAGS.SETTINGS]);

    if (current.heroVideoId) {
        try {
            await deleteMedia(current.heroVideoId);
        } catch (err) {
            logger.warn({ err }, '[SiteSettings] Failed to delete hero video on clear');
        }
    }
    return changed.length > 0;
}

/**
 * Update the sender/contact email address used as the From address for outgoing
 * Guest-facing notifications (ticket confirmations, event reminders, waitlist alerts).
 * Pass null to clear it and fall back to the SMTP_FROM_EMAIL env var.
 */
export async function updateSenderEmail(senderEmail: string | null) {
    await getOrCreateSettings();

    await db.update(siteSettings)
        .set({ senderEmail, updatedAt: new Date() })
        .where(eq(siteSettings.id, 1));
    invalidateCacheTags([CACHE_TAGS.SETTINGS]);
}

/**
 * Enable/disable maintenance mode. When enabled, hooks.server.ts shows a maintenance
 * page to non-admin/staff traffic and blocks new Guest bookings.
 * False when the site was so already.
 */
export async function setMaintenanceMode(enabled: boolean): Promise<boolean> {
    await getOrCreateSettings();

    const changed = await db.update(siteSettings)
        .set({ maintenanceMode: enabled, updatedAt: new Date() })
        .where(and(eq(siteSettings.id, 1), ne(siteSettings.maintenanceMode, enabled)))
        .returning({ id: siteSettings.id });
    invalidateCacheTags([CACHE_TAGS.SETTINGS]);
    return changed.length > 0;
}

/**
 * Open or close the gift card page (« Cartes cadeaux »). Closed, its footer
 * link is gone and /carte-cadeau answers 404; cards already sold still work.
 * False when the sale was so already.
 */
export async function setGiftCardsEnabled(enabled: boolean): Promise<boolean> {
    await getOrCreateSettings();

    const changed = await db.update(siteSettings)
        .set({ giftCardsEnabled: enabled, updatedAt: new Date() })
        .where(and(eq(siteSettings.id, 1), ne(siteSettings.giftCardsEnabled, enabled)))
        .returning({ id: siteSettings.id });
    invalidateCacheTags([CACHE_TAGS.SETTINGS]);
    return changed.length > 0;
}

/**
 * Whether gift cards are on sale. Mock-data mode has no settings and keeps
 * them open; an unreadable setting keeps them closed, so no payment is taken
 * by mistake.
 */
export async function giftCardsOnSale(): Promise<boolean> {
    if (env.USE_MOCK_DATA) return true;
    try {
        return (await getCachedSiteSettings())?.giftCardsEnabled === true;
    } catch {
        return false;
    }
}

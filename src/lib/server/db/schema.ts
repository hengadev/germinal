import { pgTable, uuid, varchar, text, timestamp, boolean, integer, pgEnum, index, check, jsonb, unique, uniqueIndex, date, primaryKey, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

// ============================================
// ENUMS
// ============================================

export const mediaTypeEnum = pgEnum('media_type', ['image', 'video']);
// What an Event's media is for (issue 045): a Visual announces the Event,
// an Event Photo shows it once it took place (its Portfolio project).
// Talent and site media have no role.
export const mediaRoleEnum = pgEnum('media_role', ['visual', 'event_photo']);

export const inquiryTypeEnum = pgEnum('inquiry_type', [
    'collaboration',
    'new_project',
    'join_roster',
    'private_event',
    'other'
]);

// Lifecycle of a Demande (issue 069), managed from the Admin inbox.
export const requestStatusEnum = pgEnum('request_status', [
    'new',
    'discussing',
    'quote_sent',
    'confirmed',
    'lost'
]);

export const reservationStatusEnum = pgEnum('reservation_status', [
    'pending',
    'processing',
    'confirmed',
    'cancelled',
    'expired'
]);

export const paymentStatusEnum = pgEnum('payment_status', [
    'pending',
    'processing',
    'succeeded',
    'failed',
    'refunded',
    'partially_refunded'
]);

export const userRoleEnum = pgEnum('user_role', ['user', 'admin', 'staff']);

export const taskStatusEnum = pgEnum('task_status', ['pending', 'in_progress', 'done']);

export const taskPriorityEnum = pgEnum('task_priority', ['low', 'medium', 'high']);
export const eventExtraUnitEnum = pgEnum('event_extra_unit', ['per_person', 'per_unit']);

export const reservationOriginEnum = pgEnum('reservation_origin', [
    'online',
    'staff',
    'walk_in'
]);

export const notificationPreferenceEnum = pgEnum('notification_preference', [
    'email',
    'sms',
    'both'
]);

export const badgeTypeEnum = pgEnum('badge_type', [
    'none',
    'featured',
    'vip',
    'popular',
    'best_value',
    'limited'
] as const);

export const discountTypeEnum = pgEnum('discount_type', ['percent', 'amount'] as const);

// A Service is a meal on a given Day — either lunch or dinner
// (ADR 0005, CONTEXT.md "Service")
// Event Visibility (issue 032, ADR 0007): who can see and book an Event.
// `draft` — Admins only; `private` — anyone holding its id link, never
// listed, indexed or the Spotlight; `public` — anyone, and it may be the
// Spotlight. Replaces the `published` flag.
export const eventVisibilityEnum = pgEnum('event_visibility', ['draft', 'private', 'public'] as const);

export const serviceKindEnum = pgEnum('service_kind', ['lunch', 'dinner'] as const);

// An Event's Deposit rule (issue 023): no Deposit, a fixed amount per seat,
// or a percentage of the price. Full payment online is percent 100.
export const depositTypeEnum = pgEnum('deposit_type', ['none', 'fixed', 'percent'] as const);

// An Event's Refund Policy (issue 027): manual (free text, each refund
// decided by an Admin) or rule-based (tiers in hours before the Seating).
export const refundPolicyTypeEnum = pgEnum('refund_policy_type', ['manual', 'rules'] as const);

// Mirrors Stripe.Dispute.Status from the installed stripe SDK (apiVersion 2025-12-15.clover)
export const disputeStatusEnum = pgEnum('dispute_status', [
    'warning_needs_response',
    'warning_under_review',
    'warning_closed',
    'needs_response',
    'under_review',
    'won',
    'lost',
    'prevented'
]);

// ============================================
// TALENT CATEGORIES
// ============================================

export const talentCategories = pgTable('talent_categories', {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 100 }).notNull().unique(),
    displayNameEn: varchar('display_name_en', { length: 100 }).notNull(),
    displayNameFr: varchar('display_name_fr', { length: 100 }).notNull(),
    slug: varchar('slug', { length: 100 }).notNull().unique(),
    description: text('description'),
    icon: varchar('icon', { length: 50 }),
    color: varchar('color', { length: 7 }),
    sortOrder: integer('sort_order').default(0).notNull(),
    published: boolean('published').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    slugIdx: index('talent_categories_slug_idx').on(table.slug),
    publishedIdx: index('talent_categories_published_idx').on(table.published),
    sortOrderIdx: index('talent_categories_sort_order_idx').on(table.sortOrder),
}));

// ============================================
// TABLES
// ============================================

export const events = pgTable('events', {
    id: uuid('id').defaultRandom().primaryKey(),
    // Nothing is required to save a Draft (ADR 0008, issue 036): the texts,
    // locations and dates may all be missing. The dates follow the Days, so
    // an Event without Days has none.
    titleEn: varchar('title_en', { length: 255 }),
    titleFr: varchar('title_fr', { length: 255 }),
    descriptionEn: text('description_en'),
    descriptionFr: text('description_fr'),
    subtitleEn: text('subtitle_en'),
    subtitleFr: text('subtitle_fr'),
    startDate: timestamp('start_date', { withTimezone: true }),
    endDate: timestamp('end_date', { withTimezone: true }),
    locationEn: varchar('location_en', { length: 500 }),
    locationFr: varchar('location_fr', { length: 500 }),
    venueNameEn: varchar('venue_name_en', { length: 200 }),
    venueNameFr: varchar('venue_name_fr', { length: 200 }),
    streetAddressEn: varchar('street_address_en', { length: 255 }),
    streetAddressFr: varchar('street_address_fr', { length: 255 }),
    districtEn: varchar('district_en', { length: 100 }),
    districtFr: varchar('district_fr', { length: 100 }),
    cityEn: varchar('city_en', { length: 100 }),
    cityFr: varchar('city_fr', { length: 100 }),
    postalCode: varchar('postal_code', { length: 20 }),
    countryEn: varchar('country_en', { length: 100 }),
    countryFr: varchar('country_fr', { length: 100 }),
    // Time Zone (ADR 0006, issue 034): IANA name of the venue's local time.
    // Seatings are stored as UTC instants but typed, shown and classified
    // (Day, lunch/dinner) on this clock ($lib/utils/event-time).
    timeZone: varchar('time_zone', { length: 64 }).notNull().default('Europe/Paris'),
    collaborators: text('collaborators'),
    timings: text('timings'),
    curatorEn: varchar('curator_en', { length: 150 }),
    curatorFr: varchar('curator_fr', { length: 150 }),
    admissionInfoEn: varchar('admission_info_en', { length: 150 }),
    admissionInfoFr: varchar('admission_info_fr', { length: 150 }),
    // Practical Info (issue 040, CONTEXT.md): arrival instructions, door
    // code, dress code, a contact on the day — written per Event in EN/FR
    // and given only to Guests holding a Ticket (Ticket page, confirmation
    // and reminder emails), never on the public Event page or in any
    // public loader (which strip it, `#lib/utils/practical-info.ts`).
    practicalInfoEn: text('practical_info_en'),
    practicalInfoFr: text('practical_info_fr'),
    // Venue Capacity (issue 021, ADR 0009): how many seats each Seating
    // puts on sale — the Admin's limit, which may exceed the room to absorb
    // no-shows. Every Seating inherits it unless it overrides its own
    // capacity. Null means no limit: inheriting Seatings take any number of
    // Reservations.
    venueCapacity: integer('venue_capacity'),
    // Deposit rule (issue 023), applied by the Pricing module
    // ($lib/utils/pricing): `none` (value 0), `fixed` (value = minor units
    // per seat) or `percent` (value = whole percent 1..100 of the price
    // after any Promo Code). Defaults to percent 100 — full payment online.
    depositType: depositTypeEnum('deposit_type').notNull().default('percent'),
    depositValue: integer('deposit_value').notNull().default(100),
    // Refund Policy (issue 027), applied by the Refund Policy module
    // ($lib/utils/refund-policy). `manual`: the EN/FR statement is shown to
    // guests and each refund is decided by an Admin. `rules`: the tiers
    // ({ hoursBefore, percent }[], validated by the module) decide it. Both
    // the texts and the tiers are kept whatever the type. New Events get a
    // full refund until 24 hours before the Seating; Events that existed
    // before 0023 got a manual policy stating the terms they had.
    refundPolicyType: refundPolicyTypeEnum('refund_policy_type').notNull().default('rules'),
    refundPolicyTextEn: text('refund_policy_text_en'),
    refundPolicyTextFr: text('refund_policy_text_fr'),
    refundPolicyTiers: jsonb('refund_policy_tiers')
        .$type<{ hoursBefore: number; percent: number }[]>()
        .notNull()
        .default(sql`'[{"hoursBefore":24,"percent":100}]'::jsonb`),
    // Booking Window (issue 035, $lib/utils/booking-window): when bookings
    // open (null: as soon as the Event is published; typed in its Time
    // Zone) and how many hours before each Seating they close (null: at
    // its start).
    bookingOpensAt: timestamp('booking_opens_at', { withTimezone: true }),
    bookingClosesHoursBefore: integer('booking_closes_hours_before'),
    // Currency (issue 042): ISO code every price of the Event is in — its
    // Services' prices, the fixed Deposit, fixed-amount Coupons and Stripe
    // Checkout. Locked once the Event has a Reservation; Reservations and
    // payments keep the currency they recorded.
    currency: varchar('currency', { length: 3 }).notNull().default('EUR'),
    // Internal Notes (issue 039): free text only Admins ever see — venue
    // contact, client, budget. Public and Staff loaders leave it out
    // (services/events PUBLIC_EVENT_COLUMNS), so it can never reach them.
    internalNotes: text('internal_notes'),
    // Dietary Requirements (issue 041, CONTEXT.md): whether the booking
    // form asks Guests for allergies or a diet (« Infos pratiques » tab).
    askDietaryRequirements: boolean('ask_dietary_requirements').notNull().default(false),
    // Recap (issue 045, ADR 0007): what took place, written after the Event
    // for its Portfolio project page, which leads with it.
    recapEn: text('recap_en'),
    recapFr: text('recap_fr'),
    // Project tint (issue 085): a deep #rrggbb colour from the photos, the
    // background of the project's band on the home page. Null = ink.
    tintColor: varchar('tint_color', { length: 7 }),
    // Post-event Thank-you (issue 054): a message mailed the morning after
    // each Day to the Guests who came (see send-thank-you-emails). Off by
    // default; the message falls back to the other language when one is
    // empty, and the optional link is an http(s) URL.
    thankYouEnabled: boolean('thank_you_enabled').notNull().default(false),
    thankYouMessageEn: text('thank_you_message_en'),
    thankYouMessageFr: text('thank_you_message_fr'),
    thankYouLinkUrl: varchar('thank_you_link_url', { length: 500 }),
    thankYouLinkLabelEn: varchar('thank_you_link_label_en', { length: 200 }),
    thankYouLinkLabelFr: varchar('thank_you_link_label_fr', { length: 200 }),
    // Staff Brief (issue 032): the general part every assigned Staff
    // member sees in the portal; each role's part lives in
    // event_role_briefs.
    staffBrief: text('staff_brief'),
    coverMediaId: uuid('cover_media_id'),
    coverVideoId: uuid('cover_video_id'),
    // Issue 078: the announcement video's shape, and whether the cover
    // image already letters in the Event's name.
    coverVideoPortrait: boolean('cover_video_portrait').notNull().default(false),
    coverShowsTitle: boolean('cover_shows_title').notNull().default(false),
    visibility: eventVisibilityEnum('visibility').notNull().default('draft'),
    isSpotlight: boolean('is_spotlight').default(false).notNull(),
    isPortfolio: boolean('is_portfolio').default(false).notNull(),
    // Created as « Il a déjà eu lieu »: it is filled in on the page of a past
    // Event, before any date is known and whatever the dates.
    alreadyHeld: boolean('already_held').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    visibilityIdx: index('events_visibility_idx').on(table.visibility),
    startDateIdx: index('events_start_date_idx').on(table.startDate),
    // Composite index for listing Public events sorted by date
    visibilityStartDateIdx: index('events_visibility_start_date_idx').on(table.visibility, table.startDate),
    spotlightIdx: index('events_spotlight_idx').on(table.isSpotlight),
    portfolioIdx: index('events_portfolio_idx').on(table.isPortfolio),
    venueCapacityCheck: check('events_venue_capacity_check',
        sql`venue_capacity IS NULL OR venue_capacity > 0`
    ),
    depositRuleCheck: check('events_deposit_rule_check',
        sql`(deposit_type = 'none' AND deposit_value = 0) OR (deposit_type = 'fixed' AND deposit_value > 0) OR (deposit_type = 'percent' AND deposit_value BETWEEN 1 AND 100)`
    ),
    // Tiers are always a JSON array; a rule-based policy has 1 to 10.
    refundPolicyCheck: check('events_refund_policy_check',
        sql`CASE WHEN jsonb_typeof(refund_policy_tiers) <> 'array' THEN false WHEN refund_policy_type = 'manual' THEN true ELSE jsonb_array_length(refund_policy_tiers) BETWEEN 1 AND 10 END`
    ),
}));

// ============================================
// EVENT DAYS & SERVICES (ADR 0005)
// ============================================

// A Day is a calendar date on which an Event takes place. An Event's Days
// are picked individually and need not be consecutive; the Event's
// startDate/endDate are derived from its first and last Day.
export const eventDays = pgTable('event_days', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    date: date('date').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('event_days_event_id_idx').on(table.eventId),
    eventDateUnique: unique('event_days_event_date_unique').on(table.eventId, table.date),
}));

// A Menu is described once per Event (EN/FR) and offered on one or more
// of its Services, each Service setting its own price (issue 022). Its
// Courses are kept in order on the Menu — always read with it, never on
// their own; the description is the note under them.
export const eventMenus = pgTable('event_menus', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    nameEn: varchar('name_en', { length: 255 }).notNull(),
    nameFr: varchar('name_fr', { length: 255 }).notNull(),
    courses: jsonb('courses')
        .$type<{
            labelEn: string;
            labelFr: string;
            dishes: {
                nameEn: string;
                nameFr: string;
                descriptionEn: string | null;
                descriptionFr: string | null;
                alternative: boolean;
                noteEn: string | null;
                noteFr: string | null;
            }[];
        }[]>()
        .notNull()
        .default(sql`'[]'::jsonb`),
    descriptionEn: text('description_en'),
    descriptionFr: text('description_fr'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('event_menus_event_id_idx').on(table.eventId),
}));

// An Event's Drinks cards (issues 086, 087), like its Menus: any number
// per Event, each with a name (FR/EN) and offered on the Services (meals)
// that pick it. Its sections in order, each with a label (FR/EN) and
// drinks in order — a drink has a name, an optional description (FR/EN)
// and an optional price in minor units of the Event's currency.
// Informational only: no link to Reservations; the drinks are paid on
// site. A card left out of a save is deleted; one left empty (no drink)
// is deleted on save.
export const eventDrinkCards = pgTable('event_drink_cards', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    nameEn: varchar('name_en', { length: 255 }).notNull(),
    nameFr: varchar('name_fr', { length: 255 }).notNull(),
    sections: jsonb('sections')
        .$type<{
            labelEn: string;
            labelFr: string;
            drinks: {
                nameEn: string;
                nameFr: string;
                descriptionEn: string | null;
                descriptionFr: string | null;
                /** Minor units of the Event's currency; null when the drink
                 * has no price of its own. */
                priceAmount: number | null;
            }[];
        }[]>()
        .notNull()
        .default(sql`'[]'::jsonb`),
    noteEn: text('note_en'),
    noteFr: text('note_fr'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('event_drink_cards_event_id_idx').on(table.eventId),
}));

// A Service is a meal (lunch or dinner) on a Day and owns one or more
// Seatings (the `event_sessions` table). The default Seating duration is
// used to fill in end times for Seatings added without one.
//
// Pricing (issue 022): the Service offers one Menu and sets its price — the
// price every Seating of the Service is booked at (in v1 a Service has a
// single Menu, so the price lives here rather than on a Menu/Service join).
// Both are optional until the Admin sets them: a Service picked on the Days
// picker starts without a Menu or price, and its Seatings cannot be booked
// until a price (possibly zero) is set. The price is in the Event's
// currency (issue 042).
export const eventServices = pgTable('event_services', {
    id: uuid('id').defaultRandom().primaryKey(),
    dayId: uuid('day_id')
        .notNull()
        .references(() => eventDays.id, { onDelete: 'cascade' }),
    kind: serviceKindEnum('kind').notNull(),
    defaultSeatingDurationMinutes: integer('default_seating_duration_minutes').notNull(),
    // NO ACTION (not RESTRICT): deleting an Event cascades to both its
    // Menus and its Services in one statement, which NO ACTION allows since
    // it is checked at the end of the statement. Deleting a Menu still
    // attached to a Service on its own is refused (the Menus service checks
    // first with a French message; the constraint is the backstop).
    menuId: uuid('menu_id')
        .references(() => eventMenus.id),
    // The Drinks card the meal offers (issue 087), like its Menu: none
    // until picked, and none again once the card is deleted (SET NULL).
    drinkCardId: uuid('drink_card_id')
        .references(() => eventDrinkCards.id, { onDelete: 'set null' }),
    // Minor units (cents), zero allowed (free Events, ADR 0001); NULL until set.
    priceAmount: integer('price_amount'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    dayIdIdx: index('event_services_day_id_idx').on(table.dayId),
    menuIdIdx: index('event_services_menu_id_idx').on(table.menuId),
    drinkCardIdIdx: index('event_services_drink_card_id_idx').on(table.drinkCardId),
    dayKindUnique: unique('event_services_day_kind_unique').on(table.dayId, table.kind),
    priceCheck: check('event_services_price_check',
        sql`price_amount IS NULL OR price_amount >= 0`
    ),
}));

// An Event extra (issue 067): something offered alongside the meals — a
// wine pairing, a workshop seat… — priced once per Event in its currency,
// either per person or per unit, with an optional total stock and a display
// order. Deactivated rather than deleted once booked (the snapshots on
// Reservations must keep making sense).
export const eventExtras = pgTable('event_extras', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    nameEn: varchar('name_en', { length: 255 }).notNull(),
    nameFr: varchar('name_fr', { length: 255 }).notNull(),
    descriptionEn: text('description_en'),
    descriptionFr: text('description_fr'),
    // Minor units (cents), zero allowed.
    priceAmount: integer('price_amount').notNull(),
    unit: eventExtraUnitEnum('unit').notNull(),
    // Total stock across the Event; null for an unlimited extra.
    stock: integer('stock'),
    position: integer('position').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('event_extras_event_id_idx').on(table.eventId),
    priceCheck: check('event_extras_price_check', sql`price_amount >= 0`),
    stockCheck: check('event_extras_stock_check', sql`stock IS NULL OR stock >= 0`),
}));

export const talents = pgTable('talents', {
    id: uuid('id').defaultRandom().primaryKey(),
    firstName: varchar('first_name', { length: 100 }).notNull(),
    lastName: varchar('last_name', { length: 100 }).notNull(),
    roleEn: varchar('role_en', { length: 150 }).notNull(),
    roleFr: varchar('role_fr', { length: 150 }).notNull(),
    bioEn: text('bio_en').notNull(),
    bioFr: text('bio_fr').notNull(),
    profileMediaId: uuid('profile_media_id'),
    categoryId: uuid('category_id').references(() => talentCategories.id),
    city: varchar('city', { length: 100 }),
    country: varchar('country', { length: 100 }),
    quoteEn: text('quote_en'),
    quoteFr: text('quote_fr'),
    specializationsEn: text('specializations_en'),
    specializationsFr: text('specializations_fr'),
    socialLinks: text('social_links'),
    published: boolean('published').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    publishedIdx: index('talents_published_idx').on(table.published),
    nameIdx: index('talents_name_idx').on(table.firstName, table.lastName),
    // Composite index for listing published talents sorted by creation date
    publishedCreatedAtIdx: index('talents_published_created_at_idx').on(table.published, table.createdAt),
    // Index for filtering by category
    categoryIdx: index('talents_category_idx').on(table.categoryId),
}));

export const media = pgTable('media', {
    id: uuid('id').defaultRandom().primaryKey(),
    type: mediaTypeEnum('type').notNull(),
    url: varchar('url', { length: 1000 }).notNull(),
    s3Key: varchar('s3_key', { length: 500 }).notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    size: integer('size').notNull(),
    eventId: uuid('event_id'),
    talentId: uuid('talent_id'),
    isCover: boolean('is_cover').default(false).notNull(),
    // Visual or Event Photo (issue 045) for an Event's media, with one
    // cover per role; null for Talent and site media.
    role: mediaRoleEnum('role'),
    siteRole: varchar('site_role', { length: 50 }),
    // Alt text per language (issue 043); public pages fall back to the
    // other language, then to the Event title or the Talent's name.
    altEn: text('alt_en'),
    altFr: text('alt_fr'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('media_event_id_idx').on(table.eventId),
    talentIdIdx: index('media_talent_id_idx').on(table.talentId),
    coverIdx: index('media_is_cover_idx').on(table.isCover),
    siteRoleIdx: index('media_site_role_idx').on(table.siteRole),
    checkEntityMutualExclusion: check('media_entity_mutual_exclusion_check',
        sql`NOT (event_id IS NOT NULL AND talent_id IS NOT NULL)`
    ),
    // One cover per role on an Event (issue 045): the Visuals' and the
    // Event Photos' (the Portfolio project's cover).
    oneCoverPerRole: uniqueIndex('media_event_role_cover_unique')
        .on(table.eventId, table.role)
        .where(sql`is_cover AND event_id IS NOT NULL`),
}));

export const siteSettings = pgTable('site_settings', {
    id: integer('id').primaryKey().default(1),
    heroImageId: uuid('hero_image_id').references(() => media.id, { onDelete: 'set null' }),
    heroVideoId: uuid('hero_video_id').references(() => media.id, { onDelete: 'set null' }),
    senderEmail: varchar('sender_email', { length: 255 }),
    maintenanceMode: boolean('maintenance_mode').default(false).notNull(),
    // « Cartes cadeaux »: off, the gift card page is closed and unlinked.
    giftCardsEnabled: boolean('gift_cards_enabled').default(false).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// ============================================
// RELATIONS
// ============================================

export const eventsRelations = relations(events, ({ many, one }) => ({
    media: many(media, { relationName: 'event_media' }),
    coverMedia: one(media, {
        fields: [events.coverMediaId],
        references: [media.id],
        relationName: 'event_cover_image',
    }),
    coverVideo: one(media, {
        fields: [events.coverVideoId],
        references: [media.id],
        relationName: 'event_cover_video',
    }),
    eventSessions: many(eventSessions),
    days: many(eventDays),
    menus: many(eventMenus),
    drinkCards: many(eventDrinkCards),
    coupons: many(coupons),
    staff: many(eventStaff),
    roleBriefs: many(eventRoleBriefs),
    tasks: many(tasks),
}));

export const eventDaysRelations = relations(eventDays, ({ one, many }) => ({
    event: one(events, {
        fields: [eventDays.eventId],
        references: [events.id],
    }),
    services: many(eventServices),
}));

export const eventDrinkCardsRelations = relations(eventDrinkCards, ({ one, many }) => ({
    event: one(events, {
        fields: [eventDrinkCards.eventId],
        references: [events.id],
    }),
    services: many(eventServices),
}));

export const eventMenusRelations = relations(eventMenus, ({ one, many }) => ({
    event: one(events, {
        fields: [eventMenus.eventId],
        references: [events.id],
    }),
    services: many(eventServices),
}));

export const eventServicesRelations = relations(eventServices, ({ one, many }) => ({
    day: one(eventDays, {
        fields: [eventServices.dayId],
        references: [eventDays.id],
    }),
    menu: one(eventMenus, {
        fields: [eventServices.menuId],
        references: [eventMenus.id],
    }),
    drinkCard: one(eventDrinkCards, {
        fields: [eventServices.drinkCardId],
        references: [eventDrinkCards.id],
    }),
    eventSessions: many(eventSessions),
}));

export const talentsRelations = relations(talents, ({ many, one }) => ({
    media: many(media),
    profileMedia: one(media, {
        fields: [talents.profileMediaId],
        references: [media.id],
    }),
    category: one(talentCategories, {
        fields: [talents.categoryId],
        references: [talentCategories.id],
    }),
}));

export const talentCategoriesRelations = relations(talentCategories, ({ many }) => ({
    talents: many(talents),
}));

export const mediaRelations = relations(media, ({ one }) => ({
    event: one(events, {
        fields: [media.eventId],
        references: [events.id],
        relationName: 'event_media',
    }),
    coverImageEvent: one(events, {
        fields: [media.id],
        references: [events.coverMediaId],
        relationName: 'event_cover_image',
    }),
    coverVideoEvent: one(events, {
        fields: [media.id],
        references: [events.coverVideoId],
        relationName: 'event_cover_video',
    }),
    talent: one(talents, {
        fields: [media.talentId],
        references: [talents.id],
    }),
}));

export const siteSettingsRelations = relations(siteSettings, ({ one }) => ({
    heroImage: one(media, {
        fields: [siteSettings.heroImageId],
        references: [media.id],
        relationName: 'site_hero_image',
    }),
    heroVideo: one(media, {
        fields: [siteSettings.heroVideoId],
        references: [media.id],
        relationName: 'site_hero_video',
    }),
}));

// ============================================
// AUTHENTICATION TABLES
// ============================================

export const users = pgTable('users', {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 255 }).notNull().unique(),
    firstName: varchar('first_name', { length: 100 }).notNull(),
    lastName: varchar('last_name', { length: 100 }).notNull(),
    phone: varchar('phone', { length: 50 }),
    passwordHash: text('password_hash').notNull(),
    role: userRoleEnum('role').notNull().default('user'),
    passwordResetToken: varchar('password_reset_token', { length: 255 }),
    passwordResetExpires: timestamp('password_reset_expires', { withTimezone: true }),
    // Set when an admin or staff account is deactivated (role back to 'user');
    // the purge-personal-data job anonymises the account a year later.
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    // The role a deactivated account comes back with. Unknown (null) for one
    // deactivated before this column: it comes back as Staff, never as Admin.
    formerRole: userRoleEnum('former_role'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    emailIdx: index('users_email_idx').on(table.email),
    firstNameIdx: index('users_first_name_idx').on(table.firstName),
    lastNameIdx: index('users_last_name_idx').on(table.lastName),
    phoneIdx: index('users_phone_idx').on(table.phone),
    passwordResetTokenIdx: index('users_password_reset_token_idx').on(table.passwordResetToken),
}));

export const sessions = pgTable('sessions', {
    id: text('id').primaryKey(),
    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    userIdIdx: index('sessions_user_id_idx').on(table.userId),
    expiresAtIndex: index('sessions_expires_at_idx').on(table.expiresAt),
}));

export const usersRelations = relations(users, ({ many }) => ({
    sessions: many(sessions),
    eventAssignments: many(eventStaff),
    createdTasks: many(tasks),
    assignedTasks: many(tasks),
    auditLogEntries: many(auditLog),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
    user: one(users, {
        fields: [sessions.userId],
        references: [users.id],
    }),
}));

// ============================================
// CONTACT FORM TABLES
// ============================================

export const contactSubmissions = pgTable('contact_submissions', {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 255 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    company: varchar('company', { length: 255 }),
    inquiryType: inquiryTypeEnum('inquiry_type').notNull(),
    message: text('message').notNull(),
    // Privatisation fields (issue 069), only filled when inquiryType is 'private_event'.
    occasion: varchar('occasion', { length: 255 }),
    preferredDates: text('preferred_dates'),
    guestCount: integer('guest_count'),
    budget: varchar('budget', { length: 255 }),
    // Demande lifecycle (issue 069).
    status: requestStatusEnum('status').default('new').notNull(),
    adminNote: text('admin_note'),
    // Set when the Demande becomes an Event (issue 070).
    eventId: uuid('event_id').references(() => events.id, { onDelete: 'set null' }),
    honeypot: varchar('honeypot', { length: 100 }),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: varchar('user_agent', { length: 500 }),
    emailSent: boolean('email_sent').default(false).notNull(),
    emailSentAt: timestamp('email_sent_at', { withTimezone: true }),
    emailError: text('email_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    contactUpdatedAtIdx: index('contact_submissions_updated_at_idx').on(table.updatedAt),
    emailIdx: index('contact_submissions_email_idx').on(table.email),
    createdAtIdx: index('contact_submissions_created_at_idx').on(table.createdAt),
    inquiryTypeIdx: index('contact_submissions_inquiry_type_idx').on(table.inquiryType),
    emailSentIdx: index('contact_submissions_email_sent_idx').on(table.emailSent),
    statusIdx: index('contact_submissions_status_idx').on(table.status),
}));

// ============================================
// EMAIL QUEUE TABLES
// ============================================

export const emailQueue = pgTable('email_queue', {
    id: uuid('id').defaultRandom().primaryKey(),
    type: varchar('type', { length: 50 }).notNull(), // 'ticket_confirmation', 'contact_notification'
    recipient: varchar('recipient', { length: 255 }).notNull(),
    subject: varchar('subject', { length: 500 }).notNull(),
    textBody: text('text_body').notNull(),
    htmlBody: text('html_body').notNull(),
    metadata: jsonb('metadata'),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(3).notNull(),
    status: varchar('status', { length: 20 }).notNull().default('pending'), // pending, sent, failed
    lastError: text('last_error'),
    lastAttemptAt: timestamp('last_attempt_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    statusIdx: index('email_queue_status_idx').on(table.status),
    createdAtIdx: index('email_queue_created_at_idx').on(table.createdAt),
    // Composite index for email queue processing with retry logic
    statusAttemptsLastAttemptIdx: index('email_queue_status_attempts_last_attempt_idx')
        .on(table.status, table.attempts, table.lastAttemptAt),
}));

// ============================================
// WAITLIST TABLES
// ============================================

export const waitlist = pgTable('waitlist', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventSessionId: uuid('event_session_id')
        .notNull()
        .references(() => eventSessions.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }).notNull(),
    // First and last name apart, as on a Reservation; name still holds the
    // full name until it is dropped.
    firstName: varchar('first_name', { length: 100 }),
    lastName: varchar('last_name', { length: 100 }),
    name: varchar('name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 50 }),
    notificationPreference: notificationPreferenceEnum('notification_preference').notNull().default('both'),
    quantity: integer('quantity').notNull().default(1),
    notified: boolean('notified').default(false).notNull(),
    notifiedAt: timestamp('notified_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // Set once the guest has been emailed that the request ended; null until then.
    endedToldAt: timestamp('ended_told_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    sessionIdIdx: index('waitlist_session_id_idx').on(table.eventSessionId),
    emailIdx: index('waitlist_email_idx').on(table.email),
    notifiedIdx: index('waitlist_notified_idx').on(table.notified),
    expiresAtIdx: index('waitlist_expires_at_idx').on(table.expiresAt),
    // Composite index for cleanup jobs
    notifiedExpiresAtIdx: index('waitlist_notified_expires_at_idx')
        .on(table.notified, table.expiresAt),
    quantityCheck: check('waitlist_quantity_check', sql`quantity > 0`),
}));

// ============================================
// COUPON AND PROMOTION CODE TABLES
// ============================================

export const coupons = pgTable('coupons', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 255 }).notNull(),
    discountType: discountTypeEnum('discount_type').notNull(),
    discountValue: integer('discount_value').notNull(),
    currency: varchar('currency', { length: 3 }),
    maxRedemptions: integer('max_redemptions'),
    redemptionCount: integer('redemption_count').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    active: boolean('active').default(true).notNull(),
    stripeCouponId: varchar('stripe_coupon_id', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('coupons_event_id_idx').on(table.eventId),
    activeIdx: index('coupons_active_idx').on(table.active),
    discountValueCheck: check('coupons_discount_value_check', sql`discount_value > 0`),
    percentRangeCheck: check('coupons_percent_range_check',
        sql`discount_type != 'percent' OR discount_value <= 100`
    ),
}));

export const promotionCodes = pgTable('promotion_codes', {
    id: uuid('id').defaultRandom().primaryKey(),
    couponId: uuid('coupon_id')
        .notNull()
        .references(() => coupons.id, { onDelete: 'cascade' }),
    code: varchar('code', { length: 50 }).notNull(),
    maxRedemptions: integer('max_redemptions'),
    redemptionCount: integer('redemption_count').default(0).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    active: boolean('active').default(true).notNull(),
    stripePromotionCodeId: varchar('stripe_promotion_code_id', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    couponIdIdx: index('promotion_codes_coupon_id_idx').on(table.couponId),
    activeIdx: index('promotion_codes_active_idx').on(table.active),
    codeUniqueIdx: unique('promotion_codes_code_unique').on(table.code),
}));

// ============================================
// GIFT CARDS (issue 063)
// ============================================

export const giftCardStatusEnum = pgEnum('gift_card_status', ['active', 'cancelled'] as const);
export const giftCardOriginEnum = pgEnum('gift_card_origin', ['online', 'admin'] as const);
// Why a ledger row moves the balance: a booking (online, issue 065), a
// payment at the door, a refund, or an Admin adjustment.
export const giftCardLedgerReasonEnum = pgEnum('gift_card_ledger_reason', [
    'booking',
    'door',
    'refund',
    'admin_adjustment',
] as const);

export const giftCards = pgTable('gift_cards', {
    id: uuid('id').defaultRandom().primaryKey(),
    // Unguessable, case-insensitive, stored normalised (GERM-XXXX-XXXX).
    code: varchar('code', { length: 50 }).notNull(),
    initialAmount: integer('initial_amount').notNull(),
    balance: integer('balance').notNull(),
    status: giftCardStatusEnum('status').notNull().default('active'),
    // One year after issue by default (set by the service).
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    // First and last names apart, as on a Reservation; recipient_name and
    // buyer_name still hold the full names until they are dropped.
    recipientFirstName: varchar('recipient_first_name', { length: 100 }),
    recipientLastName: varchar('recipient_last_name', { length: 100 }),
    recipientName: varchar('recipient_name', { length: 255 }),
    recipientEmail: varchar('recipient_email', { length: 255 }),
    message: text('message'),
    buyerFirstName: varchar('buyer_first_name', { length: 100 }),
    buyerLastName: varchar('buyer_last_name', { length: 100 }),
    buyerName: varchar('buyer_name', { length: 255 }),
    buyerEmail: varchar('buyer_email', { length: 255 }),
    origin: giftCardOriginEnum('origin').notNull().default('online'),
    stripeReference: varchar('stripe_reference', { length: 255 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    codeUniqueIdx: unique('gift_cards_code_unique').on(table.code),
    statusIdx: index('gift_cards_status_idx').on(table.status),
    expiresAtIdx: index('gift_cards_expires_at_idx').on(table.expiresAt),
    initialAmountCheck: check('gift_cards_initial_amount_check', sql`initial_amount > 0`),
    balanceCheck: check('gift_cards_balance_check', sql`balance >= 0 AND balance <= initial_amount`),
}));

export const giftCardLedger = pgTable('gift_card_ledger', {
    id: uuid('id').defaultRandom().primaryKey(),
    giftCardId: uuid('gift_card_id')
        .notNull()
        .references(() => giftCards.id, { onDelete: 'cascade' }),
    // Negative: used. Positive: credited.
    amount: integer('amount').notNull(),
    reason: giftCardLedgerReasonEnum('reason').notNull(),
    reservationId: uuid('reservation_id')
        .references(() => reservations.id, { onDelete: 'set null' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    giftCardIdIdx: index('gift_card_ledger_gift_card_id_idx').on(table.giftCardId),
    reservationIdIdx: index('gift_card_ledger_reservation_id_idx').on(table.reservationId),
}));

// ============================================
// RESERVATION AND TICKETING TABLES
// ============================================

export const eventSessions = pgTable('event_sessions', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    // Parent Service (Day + meal kind) this Seating belongs to. Every
    // Seating belongs to exactly one Service (ADR 0005); the table keeps its
    // historical name so Reservations, Waitlist and Payments are untouched.
    serviceId: uuid('service_id')
        .notNull()
        .references(() => eventServices.id, { onDelete: 'cascade' }),
    // Titles are optional (issue 020): public pages derive a label from
    // the Seating's Day, Service and start time when these are empty.
    titleEn: varchar('title_en', { length: 255 }),
    titleFr: varchar('title_fr', { length: 255 }),
    descriptionEn: text('description_en'),
    descriptionFr: text('description_fr'),
    startTime: timestamp('start_time', { withTimezone: true }).notNull(),
    endTime: timestamp('end_time', { withTimezone: true }).notNull(),
    // Effective capacity at booking time: the Event's Venue Capacity, or the
    // Seating's own when `capacityOverridden` (issue 021). Changing the
    // Venue Capacity rewrites total/available on every non-overridden
    // Seating, so booking keeps locking and decrementing these columns only.
    // Both NULL on a Seating without a limit (ADR 0009): `NULL - quantity`
    // stays NULL, so booking never runs out.
    totalCapacity: integer('total_capacity'),
    availableCapacity: integer('available_capacity'),
    capacityOverridden: boolean('capacity_overridden').default(false).notNull(),
    // Legacy per-Seating price (issue 022): the price now lives on the
    // Service. Only Seatings migrated from a Session whose price differed
    // from the one its merged Service took keep their old price here, so no
    // migrated booking price changed. Both NULL otherwise; never set for new
    // Seatings. Read only through resolveSeatingPrice ($lib/utils/seating-price).
    legacyPriceAmount: integer('legacy_price_amount'),
    legacyCurrency: varchar('legacy_currency', { length: 3 }),
    published: boolean('published').default(false).notNull(),
    allowWaitlist: boolean('allow_waitlist').default(false).notNull(),
    badgeType: badgeTypeEnum('badge_type').notNull().default('none'),
    // « Fermé aux réservations » (issue 039): set when a Staff member or
    // Admin stopped taking online bookings for this Seating. Null = open.
    // Nothing already booked changes; Walk-ins, Comps and Moves still work.
    bookingsClosedAt: timestamp('bookings_closed_at', { withTimezone: true }),
    bookingsClosedBy: uuid('bookings_closed_by').references(() => users.id, {
        onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('event_sessions_event_id_idx').on(table.eventId),
    serviceIdIdx: index('event_sessions_service_id_idx').on(table.serviceId),
    publishedIdx: index('event_sessions_published_idx').on(table.published),
    startTimeIdx: index('event_sessions_start_time_idx').on(table.startTime),
    // Composite indexes for common query patterns
    eventIdPublishedIdx: index('event_sessions_event_id_published_idx').on(table.eventId, table.published),
    publishedStartTimeIdx: index('event_sessions_published_start_time_idx').on(table.published, table.startTime),
    capacityCheck: check('event_sessions_capacity_check',
        sql`(total_capacity IS NULL AND available_capacity IS NULL) OR (available_capacity >= 0 AND available_capacity <= total_capacity)`
    ),
    timeRangeCheck: check('event_sessions_time_range_check',
        sql`end_time > start_time`
    ),
    legacyPriceCheck: check('event_sessions_legacy_price_check',
        sql`(legacy_price_amount IS NULL) = (legacy_currency IS NULL) AND (legacy_price_amount IS NULL OR legacy_price_amount >= 0)`
    ),
}));

export const reservations = pgTable('reservations', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventSessionId: uuid('event_session_id')
        .notNull()
        .references(() => eventSessions.id, { onDelete: 'restrict' }),
    // Issue 020: absent for Walk-ins, who may have no email at all, and for a
    // Comp whose Guest gave a mobile only: their Ticket leaves by text.
    guestEmail: varchar('guest_email', { length: 255 }),
    // The Guest's name in two parts (first name, last name), so each can be
    // set apart (a ticket, Stripe, the arrivals sorted by last name).
    // Nullable while guest_name is phased out: rows written by the previous
    // app version have only guest_name. guest_name still holds the full
    // name until it is dropped (see docs/deployment, the migration rule).
    guestFirstName: varchar('guest_first_name', { length: 100 }),
    guestLastName: varchar('guest_last_name', { length: 100 }),
    guestName: varchar('guest_name', { length: 255 }).notNull(),
    guestPhone: varchar('guest_phone', { length: 50 }),
    notificationPreference: notificationPreferenceEnum('notification_preference').notNull().default('both'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    quantity: integer('quantity').notNull().default(1),
    totalAmount: integer('total_amount').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('EUR'),
    status: reservationStatusEnum('status').notNull().default('pending'),
    accessToken: varchar('access_token', { length: 64 }).notNull().unique(),
    ipAddress: varchar('ip_address', { length: 45 }),
    userAgent: varchar('user_agent', { length: 500 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    reminderSent1Week: boolean('reminder_sent_1_week').default(false).notNull(),
    reminderSent1Day: boolean('reminder_sent_1_day').default(false).notNull(),
    // Issue 054: when the post-event Thank-you was mailed, so each Guest
    // is thanked at most once. Null: not yet thanked.
    thankYouSentAt: timestamp('thank_you_sent_at', { withTimezone: true }),
    isComp: boolean('is_comp').default(false).notNull(),
    // Issue 020: where the Reservation came from, and which Staff member
    // made it when it didn't come from the site. 'walk_in' marks a party
    // seated on the spot (and 021 Comps on the spot, 022 Moves reuse this).
    origin: reservationOriginEnum('origin').notNull().default('online'),
    madeBy: uuid('made_by').references(() => users.id, { onDelete: 'set null' }),
    // reservations and payments point at each other; the annotation breaks
    // the loop TypeScript cannot infer, which left both tables typed any.
    paymentId: uuid('payment_id').references((): AnyPgColumn => payments.id, { onDelete: 'set null' }),
    promotionCodeId: uuid('promotion_code_id').references(() => promotionCodes.id, { onDelete: 'set null' }),
    discountAmount: integer('discount_amount').default(0).notNull(),
    // Issue 065: how much of the total was paid with a gift card.
    giftCardAmount: integer('gift_card_amount').default(0).notNull(),
    // Issue 023: how total_amount (after discount) splits between the
    // Deposit paid online (what Stripe charges) and the Balance due at the
    // venue. deposit_amount + balance_amount = total_amount.
    depositAmount: integer('deposit_amount').notNull(),
    balanceAmount: integer('balance_amount').notNull(),
    // Issue 025: the language the Guest booked the site in, so guest
    // emails can be written in it. On a Comp made ahead, the one picked by
    // whoever invites. Null: unknown (older Reservations, Walk-ins and Comps
    // made on the spot) — emails stay in English.
    locale: varchar('locale', { length: 2 }),
    // Issue 022: when Staff last Moved this Reservation to another
    // Seating of its Service, and who did. The Token, Check-ins and
    // Balance are untouched by a Move.
    lastMovedAt: timestamp('last_moved_at', { withTimezone: true }),
    lastMovedBy: uuid('last_moved_by').references(() => users.id, {
        onDelete: 'set null',
    }),
    // Issue 019: when Staff marked the Balance as settled on the venue's
    // terminal, and who did: nothing more is owed. Both cleared on undo, and
    // when the Balance grows past what was paid.
    balanceSettledAt: timestamp('balance_settled_at', { withTimezone: true }),
    balanceSettledBy: uuid('balance_settled_by').references(() => users.id, {
        onDelete: 'set null',
    }),
    // What was collected on the terminal so far, in minor units, without the
    // gift cards used at the door (the ledger holds those). It outlives
    // balance_settled_at, so a party that grows only owes the difference.
    balanceSettledAmount: integer('balance_settled_amount').default(0).notNull(),
    // What had been paid on site, on the terminal and with gift cards, before
    // the last settlement: undoing it goes back to that, not to nothing.
    balanceKeptAmount: integer('balance_kept_amount').default(0).notNull(),
    balanceKeptGiftCardAmount: integer('balance_kept_gift_card_amount').default(0).notNull(),
    // Whether the last settlement is a payment that balance_settled_by has just
    // taken, which they may undo for a minute. Not so when a change of the party
    // brought the Balance down to what others had collected before.
    balanceSettledByPayment: boolean('balance_settled_by_payment').default(false).notNull(),
    // Dietary Requirements (issue 041, CONTEXT.md): allergies or a diet the
    // Guest declared for the whole Reservation, on an Event that asks. Health
    // data: stored only with the instant the Guest consented, shown only to
    // Admins, erased with its consent 30 days after the Seating starts
    // (jobs/purge-personal-data).
    dietaryRequirements: text('dietary_requirements'),
    dietaryConsentAt: timestamp('dietary_consent_at', { withTimezone: true }),
    // Issue 052: whether the Guest ticked « Hear about Germinal's next
    // events » when booking. Comps, Walk-ins and Staff reservations never
    // tick it. Read once, when the Reservation is confirmed.
    marketingConsent: boolean('marketing_consent').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    sessionIdIdx: index('reservations_session_id_idx').on(table.eventSessionId),
    emailIdx: index('reservations_email_idx').on(table.guestEmail),
    accessTokenIdx: index('reservations_access_token_idx').on(table.accessToken),
    statusIdx: index('reservations_status_idx').on(table.status),
    expiresAtIdx: index('reservations_expires_at_idx').on(table.expiresAt),
    // Composite indexes for common query patterns
    sessionStatusIdx: index('reservations_session_status_idx')
        .on(table.eventSessionId, table.status),
    statusExpiresIdx: index('reservations_status_expires_idx')
        .on(table.status, table.expiresAt),
    statusCreatedAtIdx: index('reservations_status_created_at_idx')
        .on(table.status, table.createdAt),
    isCompIdx: index('reservations_is_comp_idx').on(table.isComp),
    // Dietary Requirements are never stored without the Guest's consent.
    dietaryConsentCheck: check('reservations_dietary_consent_check',
        sql`dietary_requirements IS NULL OR dietary_consent_at IS NOT NULL`
    ),
    quantityCheck: check('reservations_quantity_check', sql`quantity > 0`),
    amountCheck: check('reservations_amount_check', sql`total_amount >= 0`),
    discountCheck: check('reservations_discount_check', sql`discount_amount >= 0`),
    giftCardAmountCheck: check('reservations_gift_card_amount_check', sql`gift_card_amount >= 0`),
    balanceSettledAmountCheck: check('reservations_balance_settled_amount_check', sql`balance_settled_amount >= 0`),
    balanceKeptCheck: check('reservations_balance_kept_check',
        sql`balance_kept_amount between 0 and balance_settled_amount and balance_kept_gift_card_amount >= 0`
    ),
    depositBalanceCheck: check('reservations_deposit_balance_check',
        sql`deposit_amount >= 0 AND balance_amount >= 0 AND deposit_amount + balance_amount = total_amount`
    ),
}));

// A chosen Event extra on a Reservation (issue 067): one row per extra,
// snapshotting its name, unit price and unit at the time of the booking
// (used by 068 for pricing). `restrict` keeps a booked extra from being
// deleted — it is deactivated instead.
export const reservationExtras = pgTable('reservation_extras', {
    id: uuid('id').defaultRandom().primaryKey(),
    reservationId: uuid('reservation_id')
        .notNull()
        .references(() => reservations.id, { onDelete: 'cascade' }),
    eventExtraId: uuid('event_extra_id')
        .notNull()
        .references(() => eventExtras.id, { onDelete: 'restrict' }),
    nameEn: varchar('name_en', { length: 255 }).notNull(),
    nameFr: varchar('name_fr', { length: 255 }).notNull(),
    // Minor units (cents), in the Event's currency at booking time.
    unitPrice: integer('unit_price').notNull(),
    unit: eventExtraUnitEnum('unit').notNull(),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    reservationIdIdx: index('reservation_extras_reservation_id_idx').on(table.reservationId),
    eventExtraIdIdx: index('reservation_extras_event_extra_id_idx').on(table.eventExtraId),
    unitPriceCheck: check('reservation_extras_unit_price_check', sql`unit_price >= 0`),
    quantityCheck: check('reservation_extras_quantity_check', sql`quantity > 0`),
}));

export const payments = pgTable('payments', {
    id: uuid('id').defaultRandom().primaryKey(),
    reservationId: uuid('reservation_id')
        .notNull()
        .references(() => reservations.id, { onDelete: 'restrict' }),
    stripePaymentIntentId: varchar('stripe_payment_intent_id', { length: 255 }).notNull().unique(),
    stripeClientSecret: text('stripe_client_secret'),
    amount: integer('amount').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('EUR'),
    status: paymentStatusEnum('status').notNull().default('pending'),
    stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),
    stripePaymentMethodId: varchar('stripe_payment_method_id', { length: 255 }),
    refundedAmount: integer('refunded_amount').default(0).notNull(),
    receiptUrl: varchar('receipt_url', { length: 1000 }),
    stripeChargeId: varchar('stripe_charge_id', { length: 255 }),
    lastError: text('last_error'),
    idempotencyKey: varchar('idempotency_key', { length: 255 }).notNull().unique(),
    webhookProcessedAt: timestamp('webhook_processed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    reservationIdIdx: index('payments_reservation_id_idx').on(table.reservationId),
    stripePaymentIntentIdx: index('payments_stripe_payment_intent_idx').on(table.stripePaymentIntentId),
    statusIdx: index('payments_status_idx').on(table.status),
    idempotencyKeyIdx: index('payments_idempotency_key_idx').on(table.idempotencyKey),
    // Index for monitoring unprocessed webhooks (partial index for efficiency)
    webhookProcessedIdx: index('payments_webhook_processed_idx')
        .on(table.webhookProcessedAt)
        .where(sql`webhook_processed_at IS NULL`),
    refundCheck: check('payments_refund_check',
        sql`refunded_amount >= 0 AND refunded_amount <= amount`
    ),
}));

// ============================================
// DISPUTES TABLE
// ============================================

export const disputes = pgTable('disputes', {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
        .notNull()
        .references(() => payments.id, { onDelete: 'restrict' }),
    stripeDisputeId: varchar('stripe_dispute_id', { length: 255 }).notNull().unique(),
    stripeChargeId: varchar('stripe_charge_id', { length: 255 }),
    status: disputeStatusEnum('status').notNull(),
    reason: varchar('reason', { length: 100 }),
    amount: integer('amount').notNull(),
    currency: varchar('currency', { length: 3 }).notNull().default('EUR'),
    evidenceDueBy: timestamp('evidence_due_by', { withTimezone: true }),
    adminNotifiedAt: timestamp('admin_notified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    paymentIdIdx: index('disputes_payment_id_idx').on(table.paymentId),
    stripeDisputeIdIdx: index('disputes_stripe_dispute_id_idx').on(table.stripeDisputeId),
    statusIdx: index('disputes_status_idx').on(table.status),
    amountCheck: check('disputes_amount_check', sql`amount >= 0`),
}));

// ============================================
// RESERVATION AND TICKETING RELATIONS
// ============================================

export const eventSessionsRelations = relations(eventSessions, ({ one, many }) => ({
    event: one(events, {
        fields: [eventSessions.eventId],
        references: [events.id],
    }),
    service: one(eventServices, {
        fields: [eventSessions.serviceId],
        references: [eventServices.id],
    }),
    reservations: many(reservations),
    waitlistEntries: many(waitlist),
}));

export const reservationsRelations = relations(reservations, ({ one }) => ({
    eventSession: one(eventSessions, {
        fields: [reservations.eventSessionId],
        references: [eventSessions.id],
    }),
    user: one(users, {
        fields: [reservations.userId],
        references: [users.id],
    }),
    // Found by the payment's own link (paymentsRelations): `payment_id` was never written.
    payment: one(payments),
    promotionCode: one(promotionCodes, {
        fields: [reservations.promotionCodeId],
        references: [promotionCodes.id],
    }),
}));

export const paymentsRelations = relations(payments, ({ one, many }) => ({
    reservation: one(reservations, {
        fields: [payments.reservationId],
        references: [reservations.id],
    }),
    disputes: many(disputes),
}));

export const disputesRelations = relations(disputes, ({ one }) => ({
    payment: one(payments, {
        fields: [disputes.paymentId],
        references: [payments.id],
    }),
}));

export const waitlistRelations = relations(waitlist, ({ one }) => ({
    eventSession: one(eventSessions, {
        fields: [waitlist.eventSessionId],
        references: [eventSessions.id],
    }),
}));

export const giftCardsRelations = relations(giftCards, ({ many }) => ({
    ledger: many(giftCardLedger),
}));

export const giftCardLedgerRelations = relations(giftCardLedger, ({ one }) => ({
    giftCard: one(giftCards, {
        fields: [giftCardLedger.giftCardId],
        references: [giftCards.id],
    }),
    reservation: one(reservations, {
        fields: [giftCardLedger.reservationId],
        references: [reservations.id],
    }),
}));

export const emailQueueRelations = relations(emailQueue, () => ({
    // Email queue is a standalone table with no direct relations
    // Metadata field contains JSON with references to other entities
}));

export const couponsRelations = relations(coupons, ({ one, many }) => ({
    event: one(events, {
        fields: [coupons.eventId],
        references: [events.id],
    }),
    promotionCodes: many(promotionCodes),
}));

export const promotionCodesRelations = relations(promotionCodes, ({ one, many }) => ({
    coupon: one(coupons, {
        fields: [promotionCodes.couponId],
        references: [coupons.id],
    }),
    reservations: many(reservations),
}));

// ============================================
// STAFF AND TASKS TABLES
// ============================================

export const staffRoles = pgTable('staff_roles', {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 100 }).notNull().unique(),
    permissions: text('permissions').array().notNull().default(sql`'{}'::text[]`),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const eventStaff = pgTable('event_staff', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),
    staffRoleId: uuid('staff_role_id')
        .notNull()
        .references(() => staffRoles.id, { onDelete: 'restrict' }),
    grantedPermissions: text('granted_permissions').array().notNull().default(sql`'{}'::text[]`),
    withdrawnPermissions: text('withdrawn_permissions').array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('event_staff_event_id_idx').on(table.eventId),
    userIdIdx: index('event_staff_user_id_idx').on(table.userId),
    uniqueEventUser: unique('event_staff_event_user_unique').on(table.eventId, table.userId),
}));

// A Staff role's part of an Event's Brief (issue 032): what only the
// members holding that role (and Admins) see in the portal. An empty
// body deletes the row.
export const eventRoleBriefs = pgTable('event_role_briefs', {
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    staffRoleId: uuid('staff_role_id')
        .notNull()
        .references(() => staffRoles.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    pk: primaryKey({ columns: [table.eventId, table.staffRoleId] }),
}));

export const tasks = pgTable('tasks', {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: uuid('event_id')
        .notNull()
        .references(() => events.id, { onDelete: 'cascade' }),
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by')
        .notNull()
        .references(() => users.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 255 }).notNull(),
    description: text('description'),
    dueDate: timestamp('due_date', { withTimezone: true }),
    status: taskStatusEnum('status').notNull().default('pending'),
    priority: taskPriorityEnum('priority').notNull().default('medium'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    eventIdIdx: index('tasks_event_id_idx').on(table.eventId),
    assignedToIdx: index('tasks_assigned_to_idx').on(table.assignedTo),
    createdByIdx: index('tasks_created_by_idx').on(table.createdBy),
    statusIdx: index('tasks_status_idx').on(table.status),
}));

export const checkInMethodEnum = pgEnum('check_in_method', ['scan', 'manual']);

export const checkIns = pgTable('check_ins', {
    id: uuid('id').defaultRandom().primaryKey(),
    reservationId: uuid('reservation_id')
        .notNull()
        .references(() => reservations.id, { onDelete: 'cascade' }),
    guests: integer('guests').notNull(),
    method: checkInMethodEnum('method').notNull(),
    // Kept when the account is deleted: the record of the evening stays.
    checkedInBy: uuid('checked_in_by').references(() => users.id, { onDelete: 'set null' }),
    checkedInAt: timestamp('checked_in_at', { withTimezone: true }).defaultNow().notNull(),
    // Issue 059: an id the Staff portal made for one arrival attempt. Two
    // requests with the same id (a double tap, a retry) count once.
    clientId: varchar('client_id', { length: 64 }),
    undoneAt: timestamp('undone_at', { withTimezone: true }),
    undoneBy: uuid('undone_by').references(() => users.id, { onDelete: 'set null' }),
}, (table) => ({
    reservationIdIdx: index('check_ins_reservation_id_idx').on(table.reservationId),
    clientIdIdx: uniqueIndex('check_ins_client_id_idx').on(table.clientId),
    guestsCheck: check('check_ins_guests_check', sql`guests > 0`),
}));

// ============================================
// AUDIT LOG TABLE
// ============================================

// Where a newsletter subscription came from (issue 052).
export const subscriberSourceEnum = pgEnum('subscriber_source', ['booking', 'form']);

// Newsletter subscribers (issue 052). A row is « on the list » only when
// confirmed and not unsubscribed. Emails are normalised (lower-cased,
// trimmed — utils/guest-email) and unique.
export const subscribers = pgTable('subscribers', {
    id: uuid('id').defaultRandom().primaryKey(),
    email: varchar('email', { length: 320 }).notNull().unique(),
    name: varchar('name', { length: 255 }),
    // The language the Guest booked in, for future newsletters.
    locale: varchar('locale', { length: 2 }),
    source: subscriberSourceEnum('source').notNull(),
    // When consent was given, and when the address was confirmed: at once
    // for a booking (the confirmed Reservation proves it, issue 052), on
    // the confirmation link for the form (double opt-in, issue 053). Null
    // until then: an unconfirmed row is never on the list.
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    unsubscribedAt: timestamp('unsubscribed_at', { withTimezone: true }),
    // Both unguessable (32 random bytes in hex), used by public links.
    confirmationToken: varchar('confirmation_token', { length: 64 }).notNull().unique(),
    unsubscribeToken: varchar('unsubscribe_token', { length: 64 }).notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    unsubscribeTokenIdx: index('subscribers_unsubscribe_token_idx').on(table.unsubscribeToken),
}));

export const guestNotes = pgTable('guest_notes', {
    // The Guest's normalised email (issue 050): one row per Guest,
    // created on the first note or tag.
    email: varchar('email', { length: 320 }).primaryKey(),
    // Private Admin note, plain text.
    note: text('note'),
    // Free-text tags, at most MAX_GUEST_TAGS, each up to MAX_GUEST_TAG_LENGTH.
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    // Who last saved the note and tags.
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

// Records who performed a destructive/sensitive admin action, what the
// action was, which entity it affected, and when. Kept intentionally
// lightweight (single table, single insert helper) for v1 - no
// filtering/search UI is required yet.
export const auditLog = pgTable('audit_log', {
    id: uuid('id').defaultRandom().primaryKey(),
    // Nullable + set-null on delete so the audit trail survives the
    // acting admin's user record being removed later.
    adminId: uuid('admin_id').references(() => users.id, { onDelete: 'set null' }),
    action: varchar('action', { length: 100 }).notNull(),
    entityType: varchar('entity_type', { length: 50 }).notNull(),
    entityId: varchar('entity_id', { length: 255 }),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
    createdAtIdx: index('audit_log_created_at_idx').on(table.createdAt),
    adminIdIdx: index('audit_log_admin_id_idx').on(table.adminId),
    entityIdx: index('audit_log_entity_idx').on(table.entityType, table.entityId),
}));

export const auditLogRelations = relations(auditLog, ({ one }) => ({
    admin: one(users, {
        fields: [auditLog.adminId],
        references: [users.id],
    }),
}));

// ============================================
// STAFF AND TASKS RELATIONS
// ============================================

export const eventStaffRelations = relations(eventStaff, ({ one }) => ({
    event: one(events, {
        fields: [eventStaff.eventId],
        references: [events.id],
    }),
    user: one(users, {
        fields: [eventStaff.userId],
        references: [users.id],
    }),
    staffRole: one(staffRoles, {
        fields: [eventStaff.staffRoleId],
        references: [staffRoles.id],
    }),
}));

export const eventRoleBriefsRelations = relations(eventRoleBriefs, ({ one }) => ({
    event: one(events, {
        fields: [eventRoleBriefs.eventId],
        references: [events.id],
    }),
    staffRole: one(staffRoles, {
        fields: [eventRoleBriefs.staffRoleId],
        references: [staffRoles.id],
    }),
}));

export const tasksRelations = relations(tasks, ({ one }) => ({
    event: one(events, {
        fields: [tasks.eventId],
        references: [events.id],
    }),
    assignedTo: one(users, {
        fields: [tasks.assignedTo],
        references: [users.id],
    }),
    createdBy: one(users, {
        fields: [tasks.createdBy],
        references: [users.id],
    }),
}));

import type { reservations, eventSessions, payments, media } from '#lib/server/db/schema.ts';

export type Reservation = typeof reservations.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type Media = typeof media.$inferSelect;

/**
 * What a refund notification says of the Reservation: it was `cancelled`,
 * it is still `valid` although some of its money was given back, or it is
 * left `unmentioned` and only the amount is told.
 */
export type RefundedReservationState = 'cancelled' | 'valid' | 'unmentioned';

export type CreateReservationInput = {
	sessionId: string;
	email: string;
	/** The Guest's first and last name. */
	firstName?: string;
	lastName?: string;
	/** @deprecated A client from before the split sends one name: it is
	 * split at its first space (see utils/person-name). */
	name?: string;
	phone?: string;
	quantity: number;
	notificationPreference?: 'email' | 'sms' | 'both';
	promoCode?: string;
	/** Gift card code paying toward the Deposit (issue 065). */
	giftCardCode?: string;
	/** Extras chosen at booking (issue 068): one entry per Extra. A
	 * per-person Extra ignores the quantity sent and takes the party size. */
	extras?: { extraId: string; quantity: number }[];
	/** Dietary Requirements (issue 041): stored only on an Event that asks,
	 * and only with `dietaryConsent`. */
	dietaryRequirements?: string;
	dietaryConsent?: boolean;
	honeypot?: string;
	ipAddress?: string | null;
	userAgent?: string | null;
	/** Issue 025: the language the site was shown in. Only 'fr' and 'en'
	 * are kept; anything else (including absent) is stored as null. */
	locale?: string | null;
	/** Issue 052: « Hear about Germinal's next events ». The subscription
	 * is created only when the Reservation is confirmed. */
	marketingConsent?: boolean;
};

/**
 * Input for an Admin-initiated comp (complimentary) Reservation.
 * Deliberately excludes payment/checkout-only fields (promoCode, honeypot,
 * ipAddress, userAgent) since comp Reservations skip the public checkout
 * flow entirely.
 */
export type CreateCompReservationInput = {
	/** Its id, when the form gives one: sent twice, it cannot make two. */
	id?: string;
	sessionId: string;
	/** Absent for a Guest who gave a mobile only: the Ticket leaves by text. */
	email?: string;
	firstName?: string;
	lastName?: string;
	/** @deprecated One name, split at its first space. */
	name?: string;
	phone?: string;
	quantity: number;
	notificationPreference?: 'email' | 'sms' | 'both';
	/** The language of the Ticket, picked by whoever invites. French by default. */
	locale?: 'fr' | 'en';
	/** Health data: only what the Guest has consented to being kept, the caller sees to it. */
	dietaryRequirements?: string;
};

/** For the lookups that have to say what is left to pay at the venue. */
export type DoorPaid = { giftCardPaidAtDoor: number };

export type ReservationWithDetails = Reservation & {
	eventSession: typeof eventSessions.$inferSelect & {
		event: {
			id: string;
			// Missing on an Event published unfinished (ADR 0008).
			titleEn: string | null;
			titleFr: string | null;
			locationEn: string | null;
			locationFr: string | null;
			venueNameEn: string | null;
			venueNameFr: string | null;
			streetAddressEn: string | null;
			streetAddressFr: string | null;
			cityEn: string | null;
			cityFr: string | null;
			countryEn: string | null;
			countryFr: string | null;
			// Selected only by the lookups that need them: the re-sent
			// confirmation email (postal code, Practical Info) and the Ticket
			// page (Practical Info, issue 040).
			postalCode?: string | null;
			practicalInfoEn?: string | null;
			practicalInfoFr?: string | null;
			/** The Event's Time Zone (ADR 0006). */
			timeZone: string;
			// Selected by the Ticket lookup only.
			coverMedia?: Media | null;
		};
	};
	payment: Payment | null;
};

export type TicketEmailData = {
	guestEmail: string | null;
	guestName: string;
	accessToken: string;
	/** What gift cards paid at the door so far; a Ticket sent again asks for what is left. */
	giftCardPaidAtDoor?: number;
	reservation: Reservation;
	session: typeof eventSessions.$inferSelect;
	event: {
		// Missing on an Event published unfinished (ADR 0008).
		titleEn: string | null;
		titleFr: string | null;
		id: string;
		locationEn: string | null;
		locationFr?: string | null;
		/** The Event's Time Zone (ADR 0006): times are shown on its clock. */
		timeZone: string;
		// The venue's name and address, and the Practical Info (issue 040),
		// shown to Guests in the confirmation and reminder emails. Optional
		// so callers holding a narrower Event still compile; missing pieces
		// fall back to the location line and no Practical Info section.
		venueNameEn?: string | null;
		venueNameFr?: string | null;
		streetAddressEn?: string | null;
		streetAddressFr?: string | null;
		cityEn?: string | null;
		cityFr?: string | null;
		countryEn?: string | null;
		countryFr?: string | null;
		postalCode?: string | null;
		practicalInfoEn?: string | null;
		practicalInfoFr?: string | null;
	};
	/** The Extras chosen at booking (issue 068), snapshotted at that time. */
	extras?: {
		nameFr: string;
		nameEn: string;
		unitPrice: number;
		unit: 'per_person' | 'per_unit';
		quantity: number;
	}[];
	qrCode?: string;
	googleCalendarUrl?: string;
	icsUrl?: string;
	/** Issue 026: the Reservation's language. Null (unknown, Walk-ins,
	 * older Reservations) falls back to English, as before. */
	locale?: 'fr' | 'en' | null;
};

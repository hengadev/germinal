import type { ServiceKind } from '#lib/utils/seating-times.ts';

/**
 * Shapes of the admin Seatings editor (issue 020): the Event's Days →
 * Services → Seatings as loaded for the edit page, and the payload the
 * editor posts back (parsed by `parseSeatingsPayload`).
 */

export type SeatingBadge = 'none' | 'featured' | 'vip' | 'popular' | 'best_value' | 'limited';

/** One Seating as shown in the editor. Times are `HH:MM` on its Day, in the Event's Time Zone. */
export interface EditorSeating {
	id: string;
	start: string;
	end: string;
	titleEn: string | null;
	titleFr: string | null;
	descriptionEn: string | null;
	descriptionFr: string | null;
	/** Effective capacity: the Seating's own, or the Venue Capacity; null
	 * without a limit (ADR 0009). */
	totalCapacity: number | null;
	availableCapacity: number | null;
	/** Seats held by pending, processing and confirmed Reservations —
	 * capacity cannot go below. */
	heldSeats: number;
	/** The Seating keeps its own capacity instead of the Event's Venue
	 * Capacity (issue 021). */
	capacityOverridden: boolean;
	published: boolean;
	allowWaitlist: boolean;
	badgeType: SeatingBadge;
	/** Reservations of any status pointing at the Seating (blocks removal). */
	reservationCount: number;
	/** « Fermée aux réservations » (039) : when it was closed, null = open.
	 * No save writes it: closing and reopening have actions of their own. */
	bookingsClosedAt?: Date | string | null;
	/** Null when whoever closed it has no name left to say. */
	bookingsClosedByName?: string | null;
	/** Over: there is nothing left to close. */
	ended?: boolean;
}

/** One Service (a Day's lunch or dinner) with its Seatings, by start. */
export interface EditorService {
	serviceId: string;
	date: string;
	kind: ServiceKind;
	defaultDurationMinutes: number;
	seatings: EditorSeating[];
}

/** A Seating as posted by the editor; `id` null creates one, `end` null
 * is filled from the Service's default duration. */
export interface SeatingPayload {
	id: string | null;
	start: string;
	end: string | null;
	titleEn: string | null;
	titleFr: string | null;
	descriptionEn: string | null;
	descriptionFr: string | null;
	/** The Seating's own capacity, or null to inherit the Venue Capacity. */
	capacityOverride: number | null;
	published: boolean;
	allowWaitlist: boolean;
	badgeType: SeatingBadge;
}

export interface ServiceSeatingsPayload {
	serviceId: string;
	defaultDurationMinutes: number;
	seatings: SeatingPayload[];
}

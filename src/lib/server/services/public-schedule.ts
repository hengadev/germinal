import { getPublishedScheduleByEventId, groupScheduleByDayAndService } from '#lib/server/services/event-schedule.ts';
import { getServiceOffersByEventId } from '#lib/server/services/service-pricing.ts';
import { toAccessSeating } from '#lib/server/services/event-access.ts';
import { seatingAvailability, type AccessEvent, type Viewer } from '#lib/utils/event-access.ts';
import type { ServiceKind } from '#lib/utils/seating-times.ts';
import type { DrinkSection, MenuCourse } from '#lib/types/pricing-editor.ts';

// The public schedule of an Event (issue 022, 087): Days → Services → Seatings,
// with each Service's Menu, Drinks card and price, and what each Seating
// allows. The Event page and « À venir » both load it.
/** What a Service offers on the public page (issue 022): its Menu, its
 * Drinks card (issue 087) and the price per guest, shown once per Service
 * rather than on every Seating. */
interface ServiceOffer {
  menu: {
    nameEn: string;
    nameFr: string;
    courses: MenuCourse[];
    descriptionEn: string | null;
    descriptionFr: string | null;
  } | null;
  /** The meal's Drinks card, like its Menu; null for none. */
  drinks: {
    nameEn: string;
    nameFr: string;
    sections: DrinkSection[];
    noteEn: string | null;
    noteFr: string | null;
  } | null;
  /** Minor units; null while the price is not announced yet. */
  priceAmount: number | null;
  currency: string;
}

interface SeatingCard {
  id: string;
  serviceId: string;
  /** Unit price the Seating is booked at, null while not set. */
  priceAmount: number | null;
  currency: string;
  [key: string]: unknown;
}

/**
 * Days → Services → Seatings for the page. A Seating's own price is only
 * flagged (`ownPrice`) when it differs from its Service's — a Seating
 * migrated with a legacy price — so the page shows it next to that Seating.
 */
export function buildSchedule<T extends SeatingCard>(
  rows: { dayDate: string; serviceKind: ServiceKind; item: T }[],
  offerOf: (serviceId: string, items: T[]) => ServiceOffer
) {
  return groupScheduleByDayAndService(rows).map((day) => ({
    date: day.date,
    services: day.services.map((service) => {
      const offer = offerOf(service.items[0].serviceId, service.items);
      return {
        kind: service.kind,
        ...offer,
        sessions: service.items.map((item) => ({
          ...item,
          ownPrice: item.priceAmount !== offer.priceAmount || item.currency !== offer.currency,
        })),
      };
    }),
  }));
}

/**
 * The Event's public schedule, as its page shows it: every published Seating
 * with its availability for this viewer, at the moment `now`.
 */
export async function publicScheduleOf(eventId: string, accessEvent: AccessEvent, viewer: Viewer, now: Date) {
  const scheduleRows = await getPublishedScheduleByEventId(eventId);
  const offers = await getServiceOffersByEventId(eventId);

  const rows = scheduleRows.map((row) => ({
    dayDate: row.dayDate,
    serviceKind: row.serviceKind,
    item: {
      id: row.item.id,
      serviceId: row.item.serviceId,
      titleEn: row.item.titleEn,
      titleFr: row.item.titleFr,
      descriptionEn: row.item.descriptionEn ?? null,
      descriptionFr: row.item.descriptionFr ?? null,
      startTime: row.item.startTime.toISOString(),
      endTime: row.item.endTime.toISOString(),
      priceAmount: row.item.price?.amount ?? null,
      currency: row.item.price?.currency ?? offers.get(row.item.serviceId)?.currency ?? 'EUR',
      availableCapacity: row.item.availableCapacity,
      totalCapacity: row.item.totalCapacity,
      allowWaitlist: row.item.allowWaitlist,
      badgeType: row.item.badgeType ?? 'none',
      soldOut: row.item.availableCapacity === 0,
      isPast: row.item.startTime < now,
      // Why it cannot be booked (e.g. its Service has no price yet), and
      // whether its Waitlist is open — as Event access decides.
      ...seatingAvailability({
        event: accessEvent,
        seating: toAccessSeating(row.item, row.item.price),
        viewer,
        now,
      }),
    }
  }));

  const schedule = buildSchedule(rows, (serviceId) => {
    const offer = offers.get(serviceId);
    return {
      menu: offer?.menu ?? null,
      drinks: offer?.drinks ?? null,
      priceAmount: offer?.priceAmount ?? null,
      currency: offer?.currency ?? 'EUR',
    };
  });
  return schedule;
}


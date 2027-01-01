/** The Event's Services (Day's date, kind, Menu) and its Menus, as the
 * project page shows its Menus (issue 083), and its Drinks cards with the
 * Services that offered them (issue 087). No prices. Shared by the project
 * page and the home page's bands (issue 086). */
export async function menusOfEvent(eventId: string) {
  const { db } = await import('#lib/server/db/index.ts');
  const { eventDays, eventServices, eventMenus } = await import('#lib/server/db/schema.ts');
  const { loadEventDrinkCards } = await import('#lib/server/services/service-pricing.ts');
  const { eq } = await import('drizzle-orm');
  const menuServices = await db
    .select({ date: eventDays.date, kind: eventServices.kind, menuId: eventServices.menuId, drinkCardId: eventServices.drinkCardId })
    .from(eventServices)
    .innerJoin(eventDays, eq(eventServices.dayId, eventDays.id))
    .where(eq(eventDays.eventId, eventId));
  const menus = await db
    .select({
      id: eventMenus.id,
      nameEn: eventMenus.nameEn,
      nameFr: eventMenus.nameFr,
      courses: eventMenus.courses,
      descriptionEn: eventMenus.descriptionEn,
      descriptionFr: eventMenus.descriptionFr
    })
    .from(eventMenus)
    .where(eq(eventMenus.eventId, eventId));
  const drinkCards = await loadEventDrinkCards(eventId);
  return { menuServices, menus, drinkServices: menuServices, drinkCards };
}

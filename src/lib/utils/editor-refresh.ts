/**
 * Refreshing a tab from saved data without overwriting the Admin (ADR
 * 0010, issue 018).
 *
 * A Draft saves while the Admin keeps typing, then the page data is
 * reloaded. A tab takes back from it what the server made of the save
 * (the English generated from the French), but only for the fields still
 * holding what was sent: a field changed since the save started keeps
 * what the Admin typed, and is saved by the next save.
 */

/**
 * `current`, with each field still as it was `sent` taking its `saved`
 * value instead.
 */
export function keepEdits<T extends Record<string, unknown>>(
	sent: Readonly<T>,
	current: Readonly<T>,
	saved: Readonly<T>
): T {
	const next: T = { ...current };
	for (const key of Object.keys(current) as (keyof T)[]) {
		if (Object.is(current[key], sent[key])) next[key] = saved[key];
	}
	return next;
}

/** Set `target[key]` only when it differs, so a bound field the Admin is
 * typing in is never rewritten with the same value. */
function assign<T extends object>(target: T, values: Partial<T>): void {
	for (const key of Object.keys(values) as (keyof T)[]) {
		if (!Object.is(target[key], values[key])) target[key] = values[key] as T[keyof T];
	}
}

// ---- « Dates & séances » (issue 019) -----------------------------------------

/** A Seating draft, as the Seatings editor holds it. */
export interface SeatingDraftLike {
	key: number;
	id: string | null;
	titleEn: string;
	descriptionEn: string;
	reservationCount: number;
	soldSeats: number;
}

/** A Service draft, as the Seatings editor holds it. */
export interface SeatingServiceDraftLike<S extends SeatingDraftLike = SeatingDraftLike> {
	serviceId: string;
	date: string;
	kind: string;
	seatings: S[];
}

const mealOf = (service: { date: string; kind: string }) => `${service.date}:${service.kind}`;

/**
 * After a Seatings save, give the `drafts` the Admin is still editing what
 * the save made — in place, keeping everything typed: a meal saved takes
 * its Service's id, a Seating sent takes its id (`seatingIds`: per saved
 * Service, the ids of the Seatings `sent`, in order), its Reservation
 * counts and, where not edited since, its generated English. A meal or
 * Seating that is not on the server (picked or added since the save
 * started, or removed by it) is new again: `placeholderOf` names its meal.
 */
export function adoptSavedSeatings<S extends SeatingDraftLike>(
	drafts: SeatingServiceDraftLike<S>[],
	sent: readonly SeatingServiceDraftLike<SeatingDraftLike>[],
	saved: readonly SeatingServiceDraftLike<SeatingDraftLike>[],
	seatingIds: Readonly<Record<string, readonly string[]>> | undefined,
	placeholderOf: (date: string, kind: string) => string
): void {
	const savedByMeal = new Map(saved.map((service) => [mealOf(service), service]));
	// What each Seating sent became, by its draft key.
	const idByKey = new Map<number, string>();
	const sentByKey = new Map<number, SeatingDraftLike>();
	for (const service of sent) {
		const savedService = savedByMeal.get(mealOf(service));
		const ids = savedService ? seatingIds?.[savedService.serviceId] : undefined;
		service.seatings.forEach((seating, index) => {
			sentByKey.set(seating.key, seating);
			const id = ids?.[index] ?? seating.id;
			if (id) idByKey.set(seating.key, id);
		});
	}

	for (const draft of drafts) {
		const savedService = savedByMeal.get(mealOf(draft));
		if (!savedService) {
			assign<SeatingServiceDraftLike<S>>(draft, { serviceId: placeholderOf(draft.date, draft.kind) });
			for (const seating of draft.seatings) assign<SeatingDraftLike>(seating, { id: null, reservationCount: 0, soldSeats: 0 });
			continue;
		}
		assign<SeatingServiceDraftLike<S>>(draft, { serviceId: savedService.serviceId });
		const savedById = new Map(savedService.seatings.map((seating) => [seating.id, seating]));
		for (const seating of draft.seatings) {
			const id = seating.id ?? idByKey.get(seating.key) ?? null;
			const savedSeating = id === null ? undefined : savedById.get(id);
			if (!savedSeating) {
				assign<SeatingDraftLike>(seating, { id: null, reservationCount: 0, soldSeats: 0 });
				continue;
			}
			assign<SeatingDraftLike>(seating, { id, reservationCount: savedSeating.reservationCount, soldSeats: savedSeating.soldSeats });
			const sentSeating = sentByKey.get(seating.key);
			if (sentSeating) {
				const english = (from: SeatingDraftLike) => ({ titleEn: from.titleEn, descriptionEn: from.descriptionEn });
				assign<SeatingDraftLike>(seating, keepEdits(english(sentSeating), english(seating), english(savedSeating)));
			}
		}
	}
}

// ---- « Menus & tarifs » (issue 019) ------------------------------------------

/** A Menu draft, as the pricing editor holds it. */
export interface MenuDraftLike {
	key: string;
	id: string | null;
	nameEn: string;
	descriptionEn: string;
	/** Its Courses; only those with a dish are saved, in order. */
	courses?: CourseDraftLike[];
}

/** A Course draft: only its dishes with a French name are saved, in order. */
export interface CourseDraftLike {
	key?: number;
	labelEn: string;
	dishes: {
		key?: number;
		nameEn: string;
		nameFr: string;
		descriptionEn: string | null;
		noteEn: string | null;
	}[];
}

/**
 * After a pricing save, give the `menus` the Admin is still editing what
 * the save made — in place, keeping everything typed: a Menu sent takes
 * its id (`menuIds`, by key) and, where not edited since, its generated
 * English. A Menu not on the server is new again.
 */
export function adoptSavedMenus<M extends MenuDraftLike>(
	menus: M[],
	sent: readonly MenuDraftLike[],
	saved: readonly MenuDraftLike[],
	menuIds: Readonly<Record<string, string>> | undefined
): void {
	const sentByKey = new Map(sent.map((menu) => [menu.key, menu]));
	const savedById = new Map(saved.map((menu) => [menu.id, menu]));
	for (const menu of menus) {
		const sentMenu = sentByKey.get(menu.key);
		const id = menu.id ?? (sentMenu ? menuIds?.[menu.key] : undefined) ?? null;
		const savedMenu = id === null ? undefined : savedById.get(id);
		if (!savedMenu) {
			assign<MenuDraftLike>(menu, { id: null });
			continue;
		}
		assign<MenuDraftLike>(menu, { id });
		if (sentMenu) {
			const english = (from: MenuDraftLike) => ({ nameEn: from.nameEn, descriptionEn: from.descriptionEn });
			assign<MenuDraftLike>(menu, keepEdits(english(sentMenu), english(menu), english(savedMenu)));
			adoptCourseEnglish(menu.courses ?? [], sentMenu.courses ?? [], savedMenu.courses ?? []);
		}
	}
}

/** A Course (and each of its dishes) sent takes its saved English where
 * not edited since: what was saved is what was sent with French, in the
 * same order. */
function adoptCourseEnglish(courses: CourseDraftLike[], sent: CourseDraftLike[], saved: CourseDraftLike[]): void {
	const written = (dishes: CourseDraftLike['dishes']) => dishes.filter((dish) => dish.nameFr.trim());
	const kept = sent.filter((course) => written(course.dishes).length > 0);
	if (kept.length !== saved.length) return;
	for (const course of courses) {
		const i = kept.findIndex((c) => c.key === course.key);
		if (i === -1) continue;
		assign(course, keepEdits({ labelEn: kept[i].labelEn }, { labelEn: course.labelEn }, { labelEn: saved[i].labelEn }));
		const keptDishes = written(kept[i].dishes);
		if (keptDishes.length !== saved[i].dishes.length) continue;
		for (const dish of course.dishes) {
			const d = keptDishes.findIndex((k) => k.key === dish.key);
			if (d === -1) continue;
			// Saved rows hold null where the draft holds '', so both read as ''.
			const english = (from: CourseDraftLike['dishes'][number]) => ({
				nameEn: from.nameEn,
				descriptionEn: from.descriptionEn ?? '',
				noteEn: from.noteEn ?? '',
			});
			assign(dish, keepEdits(english(keptDishes[d]), english(dish), english(saved[i].dishes[d])));
		}
	}
}

/** A Service as priced in « Menus & tarifs ». */
export interface PricingServiceDraftLike {
	serviceId: string;
	date: string;
	kind: string;
	seatingCount: number;
	legacySeatings: unknown[];
}

/**
 * The pricing drafts of the meals `picked` in « Dates & séances », saved or
 * not. A meal already priced keeps its draft; one picked again takes back
 * the draft set `aside` when it was un-picked; a saved one comes as saved;
 * any other is new: `make` gives its draft. A saved meal goes by its
 * Service's id, one not saved yet by an id of its own, which the server
 * does not know. `null` when the same meals are listed: their ids and
 * counts are then updated in place.
 */
export function followPickedMeals<P extends PricingServiceDraftLike, M extends { date: string; kind: string }>(
	current: P[],
	picked: readonly M[],
	saved: readonly P[],
	aside: Map<string, P>,
	make: (meal: M) => P
): P[] | null {
	const savedByMeal = new Map(saved.map((service) => [mealOf(service), service]));
	const left = new Map(current.map((service) => [mealOf(service), service]));
	const next = picked.map((meal) => {
		const key = mealOf(meal);
		const service = savedByMeal.get(key);
		const draft = left.get(key) ?? aside.get(key) ?? service ?? make(meal);
		left.delete(key);
		aside.delete(key);
		assign<PricingServiceDraftLike>(draft, { serviceId: service?.serviceId ?? `new:${key}`, seatingCount: service?.seatingCount ?? 0 });
		const legacySeatings = service?.legacySeatings ?? [];
		if (JSON.stringify(draft.legacySeatings) !== JSON.stringify(legacySeatings)) assign<PricingServiceDraftLike>(draft, { legacySeatings });
		return draft;
	});
	for (const [key, draft] of left) aside.set(key, draft);
	return next.length === current.length && next.every((draft, index) => draft === current[index]) ? null : next;
}

/**
 * Whether « Menus & tarifs » has nothing to save, from what its form held
 * once `saved` and holds `now` (`serializeForm`). A meal taken away in
 * « Dates & séances » goes with its Day: that is not a change of the prices.
 */
export function samePrices(saved: string, now: string): boolean {
	const read = (form: string) => {
		const { pricing, ...others } = Object.fromEntries(JSON.parse(form) as [string, string][]);
		const { services, ...rest } = JSON.parse(pricing) as { services: { serviceId: string }[] };
		return { services, rest: JSON.stringify([rest, others]) };
	};
	const [before, after] = [read(saved), read(now)];
	const listed = new Set(after.services.map((service) => service.serviceId));
	const kept = before.services.filter((service) => listed.has(service.serviceId));
	return before.rest === after.rest && JSON.stringify(kept) === JSON.stringify(after.services);
}

// ---- « Carte des boissons » (issue 087) ---------------------------------------

/** A Drinks card draft: its name, then only its drinks with a French name
 * are saved, in order, and only its sections keeping one. */
export interface DrinkCardDraftLike {
	key: string;
	id: string | null;
	nameEn: string;
	sections: {
		key?: number;
		labelEn: string;
		drinks: { key?: number; nameEn: string; nameFr: string; descriptionEn: string }[];
	}[];
	noteEn: string;
}

/** An Extra draft, as the Extras editor holds it. */
export interface ExtraDraftLike {
	key: string;
	id: string | null;
	nameEn: string;
	descriptionEn: string;
}

/** After a pricing save, like `adoptSavedMenus`: an Extra sent takes its id
 * (`extraIds`, by key) and, where not edited since, its generated English. */
export function adoptSavedExtras<E extends ExtraDraftLike>(
	extras: E[],
	sent: readonly ExtraDraftLike[],
	saved: readonly ExtraDraftLike[],
	extraIds: Readonly<Record<string, string>> | undefined
): void {
	const english = ({ nameEn, descriptionEn }: ExtraDraftLike) => ({ nameEn, descriptionEn });
	for (const extra of extras) {
		const id = extraIds?.[extra.key] ?? extra.id;
		assign<ExtraDraftLike>(extra, { id });
		const sentExtra = sent.find(({ key }) => key === extra.key);
		const savedExtra = saved.find((s) => s.id === id);
		if (sentExtra && savedExtra) {
			assign<ExtraDraftLike>(extra, keepEdits(english(sentExtra), english(extra), english(savedExtra)));
		}
	}
}

/**
 * After a pricing save, give the `cards` the Admin is still editing what
 * the save made — in place, keeping everything typed (issue 087), like
 * `adoptSavedMenus`: a card sent takes its id (`drinkCardIds`, by key) and,
 * where not edited since, its generated English — its name, then each kept
 * section and drink, matched by key between the draft and what was sent,
 * then by position with what was saved. A card not on the server is new
 * again.
 */
export function adoptSavedDrinkCards<C extends DrinkCardDraftLike>(
	cards: C[],
	sent: readonly DrinkCardDraftLike[],
	saved: readonly DrinkCardDraftLike[],
	drinkCardIds: Readonly<Record<string, string>> | undefined
): void {
	const sentByKey = new Map(sent.map((card) => [card.key, card]));
	const savedById = new Map(saved.map((card) => [card.id, card]));
	for (const card of cards) {
		const sentCard = sentByKey.get(card.key);
		const id = card.id ?? (sentCard ? drinkCardIds?.[card.key] : undefined) ?? null;
		const savedCard = id === null ? undefined : savedById.get(id);
		if (!savedCard) {
			assign<DrinkCardDraftLike>(card, { id: null });
			continue;
		}
		assign<DrinkCardDraftLike>(card, { id });
		if (sentCard) {
			assign<DrinkCardDraftLike>(card, keepEdits({ nameEn: sentCard.nameEn }, { nameEn: card.nameEn }, { nameEn: savedCard.nameEn }));
			assign<DrinkCardDraftLike>(card, keepEdits({ noteEn: sentCard.noteEn }, { noteEn: card.noteEn }, { noteEn: savedCard.noteEn }));
			adoptDrinkCardEnglish(card.sections ?? [], sentCard.sections ?? [], savedCard.sections ?? []);
		}
	}
}

/** A section (and each of its drinks) sent takes its saved English where
 * not edited since: what was saved is what was sent with French, in the
 * same order. */
function adoptDrinkCardEnglish(
	cards: DrinkCardDraftLike['sections'],
	sent: DrinkCardDraftLike['sections'],
	saved: DrinkCardDraftLike['sections']
): void {
	const written = (drinks: DrinkCardDraftLike['sections'][number]['drinks']) => drinks.filter((drink) => drink.nameFr.trim());
	const kept = sent.filter((section) => written(section.drinks).length > 0);
	if (kept.length !== saved.length) return;
	for (const section of cards) {
		const i = kept.findIndex((k) => k.key === section.key);
		if (i === -1) continue;
		const keptDrinks = written(kept[i].drinks);
		if (keptDrinks.length !== saved[i].drinks.length) continue;
		assign(section, keepEdits({ labelEn: kept[i].labelEn }, { labelEn: section.labelEn }, { labelEn: saved[i].labelEn }));
		for (const drink of section.drinks) {
			const d = keptDrinks.findIndex((k) => k.key === drink.key);
			if (d === -1) continue;
			const english = (from: DrinkCardDraftLike['sections'][number]['drinks'][number]) => ({
				nameEn: from.nameEn,
				descriptionEn: from.descriptionEn,
			});
			assign(drink, keepEdits(english(keptDrinks[d]), english(drink), english(saved[i].drinks[d])));
		}
	}
}

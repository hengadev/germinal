/**
 * What the public Event page shows, in the reader's language: the
 * announcement (Days → Services → Seatings, prices, Menus, what can be
 * booked) and the Portfolio project. Layout lives in the components; every
 * word comes through `t` (svelte-i18n's `$t`).
 */
import { localizedText } from './event-text';
import { parseCollaborators, parseTimings } from './programme-lines';
import { formatCurrency } from './currency';
import { formatDayKey, formatSeatingDateTime, formatSeatingTime, type EventTimeLocale } from './event-time';
import { depositRuleOf, isFullPayment, priceReservation, type DepositRule } from './pricing';
import { describeRefundPolicy, refundPolicyOf, type RefundPolicy } from './refund-policy';
import { formatProjectDates } from './project-dates';
import { derivedSeatingTitle } from './seating-title';
import type { BookingRefusal } from './event-access';
import type { MenuCourse } from '#lib/types/pricing-editor.ts';
import type { DrinkSection } from '#lib/types/pricing-editor.ts';

export type Translate = (id: string, options?: { values?: Record<string, string | number> }) => string;

export interface Credit {
	name: string;
	role: string;
	/** The Talent's profile, when the Collaborator is one. */
	href: string | null;
}

export interface PageMedium {
	id: string;
	type: string;
	url: string;
	altEn?: string | null;
	altFr?: string | null;
}

/** What a visitor can do with a Seating. */
export type SeatingState = 'open' | 'limited' | 'waitlist' | 'full' | 'not-open' | 'closed' | 'unpriced' | 'past' | 'unavailable';

/** A Seating as the page loads it. */
export interface PageSeating {
	id: string;
	titleEn?: string;
	titleFr?: string;
	descriptionEn?: string | null;
	descriptionFr?: string | null;
	startTime: string;
	endTime: string;
	priceAmount: number | null;
	currency: string;
	/** Both null on a Seating without a limit (ADR 0009). */
	availableCapacity: number | null;
	totalCapacity: number | null;
	allowWaitlist: boolean;
	soldOut: boolean;
	isPast: boolean;
	badgeType?: string | null;
	bookingRefusal?: BookingRefusal | null;
	bookingOpensAt?: Date | string | null;
	waitlistOpen?: boolean;
}

export interface PageService {
	kind: 'lunch' | 'dinner';
	menu: {
		nameEn: string;
		nameFr: string;
		courses: MenuCourse[];
		descriptionEn: string | null;
		descriptionFr: string | null;
	} | null;
	/** The meal's Drinks card (issue 087), like its Menu; null for none. */
	drinks: StoredDrinkCard | null;
	priceAmount: number | null;
	currency: string;
	sessions: PageSeating[];
}

export interface PageDay {
	date: string;
	services: PageService[];
}

export interface SeatingView {
	seating: PageSeating;
	id: string;
	start: string;
	end: string;
	/** Its own title, or null when it only has the one derived from its time. */
	title: string | null;
	description: string;
	/** A VIP Seating sits behind a threshold (DESIGN.md, the Threshold Rule). */
	vip: boolean;
	state: SeatingState;
	/** « Il reste 3 places », « Complet », « Réservations à partir du… ». */
	status: string;
	bookable: boolean;
}

export interface ServiceView {
	kind: 'lunch' | 'dinner';
	label: string;
	/** « 85 € », « Gratuit », « Tarif à venir ». */
	price: string;
	priced: boolean;
	/** What is paid online and what at the venue, or empty. */
	depositNote: string;
	seatings: SeatingView[];
}

export interface DayView {
	date: string;
	label: string;
	services: ServiceView[];
}

export interface MenuView {
	name: string;
	/** Its Courses in order, in the page's language; dishes after the
	 * first are served together unless marked as alternatives. */
	courses: MenuCourseView[];
	/** The note under the Courses (wine pairing, allergens…); empty when none. */
	note: string;
	/** Where it is served (« Dîner · ven. 12 mars »), when the Event has several Menus. */
	services: string[];
}

export type BookingSummary = 'open' | 'not-open' | 'waitlist' | 'full' | 'closed' | 'past' | 'unpriced';

const LIMITED_SHARE = 0.2;
const LIMITED_MIN = 3;

/** The reader's language for the formatters that only know French and English. */
export const pageLang = (locale: string | null | undefined): EventTimeLocale => (locale?.startsWith('en') ? 'en' : 'fr');

/** A price without the cents when there are none: « 85 € », not « 85,00 € ». */
export function formatPrice(amount: number, currency: string, lang: EventTimeLocale): string {
	return formatCurrency(amount, currency, lang === 'fr' ? 'fr-FR' : 'en-GB').replace(/[.,]00(?=\D*$)/, '');
}

/** Text split on blank lines. */
export function paragraphsOf(text: string): string[] {
	return text
		.split(/\n\s*\n/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean);
}

/** The Collaborators (stored as JSON), a half-written one left out. */
export function creditsOf(json: string | null | undefined, lang: EventTimeLocale): Credit[] {
	return parseCollaborators(json)
		.filter((c) => c.name.trim() && c.role.trim())
		.map((c) => ({
			name: c.name,
			role: localizedText(c.roleEn, c.role, lang),
			href: c.talentId ? `/talents/${c.talentId}` : null,
		}));
}

/** The Timings (stored as JSON), e.g. « Accueil 19:45 », a half-written one
 * left out. */
export function timingsOf(json: string | null | undefined, lang: EventTimeLocale): { label: string; time: string }[] {
	return parseTimings(json)
		.filter((timing) => timing.label.trim() && timing.time.trim())
		.map((timing) => ({ label: localizedText(timing.labelEn, timing.label, lang), time: timing.time }));
}

type Localized = Record<string, unknown>;
const text = (lang: EventTimeLocale, e: Localized, field: string) =>
	localizedText(e[`${field}En`] as string | null, e[`${field}Fr`] as string | null, lang);

/** The venue's address, one line each: name, street, district and city. */
export function venueLinesOf(e: Localized, lang: EventTimeLocale): string[] {
	const city = [e.postalCode as string | null, text(lang, e, 'city')].filter(Boolean).join(' ');
	return [
		text(lang, e, 'venueName'),
		text(lang, e, 'streetAddress'),
		[text(lang, e, 'district'), city].filter(Boolean).join(', '),
		text(lang, e, 'country'),
	].filter(Boolean);
}

/**
 * What a visitor can do with a Seating. A few seats left (a fifth of it, or
 * three) reads as « limited », as does a Seating badged so.
 */
export function seatingStateOf(s: PageSeating): SeatingState {
	if (s.isPast || s.bookingRefusal === 'started') return 'past';
	// A Seating whose Service has no price yet is neither bookable nor
	// wait-listed, whether or not it is full.
	if (s.bookingRefusal === 'not-priced' || s.priceAmount == null) return 'unpriced';
	if (s.bookingRefusal === 'event-not-published' || s.bookingRefusal === 'seating-unpublished') return 'unavailable';
	// Outside the Booking Window (035): no booking, no Waitlist.
	if (s.bookingRefusal === 'not-open') return 'not-open';
	if (s.bookingRefusal === 'closed') return 'closed';
	if (s.soldOut || s.bookingRefusal === 'full') return (s.waitlistOpen ?? s.allowWaitlist) ? 'waitlist' : 'full';
	if (
		s.badgeType === 'limited' ||
		(s.availableCapacity !== null && s.totalCapacity !== null &&
			s.availableCapacity <= Math.max(LIMITED_MIN, Math.ceil(s.totalCapacity * LIMITED_SHARE)))
	) {
		return 'limited';
	}
	return 'open';
}

function seatingStatus(t: Translate, state: SeatingState, s: PageSeating, zone: string, lang: EventTimeLocale): string {
	const left = s.availableCapacity;
	switch (state) {
		case 'past':
			return t('events.page.seating.ended');
		case 'unpriced':
			return t('events.priceToBeAnnounced');
		case 'unavailable':
			return t('events.page.seating.unavailable');
		case 'not-open':
			return s.bookingOpensAt
				? t('booking.bookingOpensOn', { values: { date: formatSeatingDateTime(s.bookingOpensAt, zone, lang) } })
				: t('events.page.seating.opensSoon');
		case 'closed':
			return t('booking.bookingClosed');
		case 'waitlist':
			return t('events.page.seating.waitlist');
		case 'full':
			return t('events.page.seating.full');
		case 'limited':
			if (left === null) return t('events.page.seating.open');
			return left === 1 ? t('events.page.seating.lastSeat') : t('events.page.seating.seatsLeft', { values: { count: left } });
		default:
			return left === null ? t('events.page.seating.open') : t('events.page.seating.seats', { values: { count: left } });
	}
}

/** What the Event's booking comes to, from its Seatings' states (the announcement's summary). */
export function bookingSummaryOf(seatings: { state: SeatingState; bookable: boolean }[]): BookingSummary {
	const upcoming = seatings.filter((s) => s.state !== 'past');
	const firstNotOpen = upcoming.find((s) => s.state === 'not-open');
	return seatings.some((s) => s.bookable)
		? 'open'
		: firstNotOpen
			? 'not-open'
			: upcoming.some((s) => s.state === 'waitlist')
				? 'waitlist'
				: upcoming.length === 0
					? 'past'
					: upcoming.every((s) => s.state === 'full')
						? 'full'
						: upcoming.every((s) => s.state === 'closed')
							? 'closed'
							: 'unpriced';
}

/** The booking summary of a whole schedule, and when its first Seating not yet open opens for booking. */
export function upcomingBookingOf(schedule: PageDay[]): { summary: BookingSummary; opensAt: Date | string | null } {
	const seatings = schedule
		.flatMap((day) => day.services)
		.flatMap((service) => service.sessions)
		.map((s) => {
			const state = seatingStateOf(s);
			return { state, bookable: state === 'open' || state === 'limited', opensAt: s.bookingOpensAt ?? null };
		});
	const notOpen = seatings.find((s) => s.state === 'not-open');
	return { summary: bookingSummaryOf(seatings), opensAt: notOpen?.opensAt ?? null };
}

/** The announcement: Days → Services → Seatings and what they add up to. */
export function eventPage(event: Localized, schedule: PageDay[], locale: string | null | undefined, t: Translate) {
	const lang = pageLang(locale);
	const zone = event.timeZone as string;
	const deposit: DepositRule = depositRuleOf(event);
	const refundPolicy: RefundPolicy = refundPolicyOf(event);

	const depositNote = (amount: number | null, currency: string) => {
		if (amount === null || amount === 0 || isFullPayment(deposit)) return '';
		const price = priceReservation({ unitPrice: amount, seats: 1, deposit });
		if (price.balance === 0) return '';
		if (price.deposit === 0) return t('events.noDepositNote');
		return t('events.depositPerGuest', { values: { amount: formatPrice(price.deposit, currency, lang) } });
	};
	const servicePrice = (amount: number | null, currency: string) =>
		amount === null ? t('events.priceToBeAnnounced') : amount === 0 ? t('events.free') : formatPrice(amount, currency, lang);

	const days: DayView[] = schedule.map((day) => ({
		date: day.date,
		label: formatDayKey(day.date, lang, { weekday: 'long', day: 'numeric', month: 'long' }),
		services: day.services.map((service) => ({
			kind: service.kind,
			label: t(service.kind === 'lunch' ? 'events.lunch' : 'events.dinner'),
			price: servicePrice(service.priceAmount, service.currency),
			priced: service.priceAmount !== null && service.priceAmount > 0,
			depositNote: depositNote(service.priceAmount, service.currency),
			// Listed in time order: badges other than VIP and Limited are not shown.
			seatings: service.sessions
				.toSorted((a, b) => +new Date(a.startTime) - +new Date(b.startTime))
				.map((s) => {
					const state = seatingStateOf(s);
					const own = localizedText(s.titleEn, s.titleFr, lang);
					return {
						seating: s,
						id: s.id,
						start: formatSeatingTime(s.startTime, zone, lang),
						end: formatSeatingTime(s.endTime, zone, lang),
						title: own && own !== derivedSeatingTitle(s.startTime, { timeZone: zone }, lang) ? own : null,
						description: localizedText(s.descriptionEn, s.descriptionFr, lang),
						vip: s.badgeType === 'vip',
						state,
						status: seatingStatus(t, state, s, zone, lang),
						bookable: state === 'open' || state === 'limited',
					};
				}),
		})),
	}));

	const services = days.flatMap((day) => day.services);
	const seatings = services.flatMap((service) => service.seatings);

	// One Menu served at several Services is shown once. The Drinks card
	// of each meal (issue 087) is likewise shown once by name.
	const menus: MenuView[] = [];
	// Each distinct Drinks card offered (issue 087), in order of the first
	// meal that offers it.
	const drinks: DrinksView[] = [];
	const drinkNames = new Set<string>();
	for (const day of schedule) {
		for (const service of day.services) {
			const card = drinksViewOf(service.drinks, service.currency, lang);
			if (card && !drinkNames.has(card.name)) {
				drinkNames.add(card.name);
				drinks.push(card);
			}
		}
	}
	for (const [d, day] of schedule.entries()) {
		for (const [s, service] of day.services.entries()) {
			if (!service.menu) continue;
			const name = localizedText(service.menu.nameEn, service.menu.nameFr, lang);
			const courses = menuCourseViews(service.menu.courses, lang);
			const note = localizedText(service.menu.descriptionEn, service.menu.descriptionFr, lang);
			const where = `${days[d].services[s].label} · ${formatDayKey(day.date, lang, { weekday: 'short', day: 'numeric', month: 'short' })}`;
			const same = menus.find(
				(menu) => menu.name === name && menu.note === note && JSON.stringify(menu.courses) === JSON.stringify(courses)
			);
			if (same) same.services.push(where);
			else menus.push({ name, courses, note, services: [where] });
		}
	}

	const upcoming = seatings.filter((s) => s.state !== 'past');
	const firstNotOpen = upcoming.find((s) => s.state === 'not-open');
	const summary = bookingSummaryOf(seatings);
	const summaryLabel = {
		open: t('events.page.book'),
		'not-open': firstNotOpen?.status ?? '',
		waitlist: t('events.page.summary.waitlist'),
		full: t('events.page.seating.full'),
		closed: t('booking.bookingClosed'),
		past: t('events.page.summary.past'),
		unpriced: t('events.priceToBeAnnounced'),
	}[summary];

	const refund = describeRefundPolicy(refundPolicy, lang, { fullPayment: isFullPayment(deposit) });

	return {
		lang,
		hero: heroOf(event),
		title: text(lang, event, 'title'),
		subtitle: text(lang, event, 'subtitle'),
		description: paragraphsOf(text(lang, event, 'description')),
		venueLines: venueLinesOf(event, lang),
		venueName: text(lang, event, 'venueName') || text(lang, event, 'location'),
		place: [text(lang, event, 'district'), text(lang, event, 'city')].filter(Boolean).join(', '),
		credits: creditsOf(event.collaborators as string | null, lang),
		timings: timingsOf(event.timings as string | null, lang),
		curator: text(lang, event, 'curator'),
		admission: text(lang, event, 'admissionInfo'),
		dates: formatProjectDates(
			days.map((day) => day.date),
			lang
		),
		priceLine: priceLineOf(schedule, lang, t),
		days,
		menus,
		/** The distinct Drinks cards offered (issues 086, 087), after the
		 * Menus, in order of the first meal that offers each. */
		drinks,
		summary,
		summaryLabel,
		/** Under the Seatings: what is paid when, the Refund Policy, the dietary question. */
		conditions: [
			services.find((service) => service.depositNote)?.depositNote ?? '',
			refund ?? '',
			event.askDietaryRequirements ? t('events.page.dietaryNote') : '',
		].filter(Boolean),
		deposit,
		refundPolicy,
	};
}

export type EventPage = ReturnType<typeof eventPage>;

/** The first screen of the announcement (issue 078): the promotional
 * video, else the cover image, full frame. */
export interface HeroMedium {
	type: 'image' | 'video';
	src: string;
	/** The still shown before the video plays and under reduced motion: the cover. */
	poster: string | null;
	shape: 'portrait' | 'landscape';
	/** The image already shows the Event's name: the page does not repeat it. */
	hasName: boolean;
}

/** The page's Hero: the Event's video, else its cover image, else null. */
export function heroOf(event: Localized): HeroMedium | null {
	const video = event.coverVideo as { type?: string; url?: string } | null | undefined;
	const cover = event.coverMedia as { url?: string } | null | undefined;
	if (video?.type === 'video' && typeof video.url === 'string') {
		return {
			type: 'video',
			src: video.url,
			poster: typeof cover?.url === 'string' ? cover.url : null,
			shape: event.coverVideoPortrait ? 'portrait' : 'landscape',
			hasName: false,
		};
	}
	if (typeof cover?.url === 'string') {
		return {
			type: 'image',
			src: cover.url,
			poster: null,
			shape: 'landscape',
			hasName: event.coverShowsTitle === true,
		};
	}
	return null;
}

/** The Event's price in one line: « 85 € par convive », « À partir de 45 € », « Gratuit, sur réservation ». */
export function priceLineOf(schedule: PageDay[], lang: EventTimeLocale, t: Translate): string {
	const priced = schedule.flatMap((day) => day.services).filter((service) => service.priceAmount !== null);
	if (priced.length === 0) return t('events.priceToBeAnnounced');
	const amounts = new Set(priced.map((service) => service.priceAmount as number));
	const lowest = Math.min(...amounts);
	if (lowest === 0 && amounts.size === 1) return t('events.page.price.freeBooking');
	const amount = formatPrice(lowest, priced[0].currency, lang);
	return t(amounts.size === 1 ? 'events.page.price.each' : 'events.page.price.from', { values: { amount } });
}

/** A Service as the project page loads it: its Day's date, its kind and
 * the Menu it offered — and the Drinks card it offered (issue 087). */
export interface ProjectMenuService {
	date: string;
	kind: 'lunch' | 'dinner';
	menuId: string | null;
	drinkCardId?: string | null;
}

/** A Menu's Courses as stored on `event_menus` (both languages). */
export interface StoredMenuCourse {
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
}

/** A dish as the Menu sheet and the project page render it. */
export interface MenuDishView {
	name: string;
	/** A quieter line under the name; empty when none. */
	description: string;
	/** True when served instead of the previous dish (« ou »). */
	alternative: boolean;
	/** The alternative's short note (« options sans gluten »); empty when none. */
	note: string;
}

/** A Course as the Menu sheet and the project page render it. */
export interface MenuCourseView {
	label: string;
	dishes: MenuDishView[];
}

/** A Menu's Courses in the reader's language, with the same French/
 * English fallback as the rest of the page: each dish's name, then its
 * description, and « ou » before an alternative (never the first of a
 * Course). Courses and dishes without a name are left out. */
export function menuCourseViews(courses: readonly StoredMenuCourse[], lang: EventTimeLocale): MenuCourseView[] {
	return courses
		.map((course) => ({
			label: localizedText(course.labelEn, course.labelFr, lang).trim(),
			dishes: course.dishes
				.map((dish, d) => ({
					name: localizedText(dish.nameEn, dish.nameFr, lang).trim(),
					description: localizedText(dish.descriptionEn, dish.descriptionFr, lang).trim(),
					alternative: dish.alternative && d > 0,
					note: localizedText(dish.noteEn, dish.noteFr, lang).trim(),
				}))
				.filter((dish) => dish.name !== ''),
		}))
		.filter((course) => course.dishes.length > 0);
}

/** A Drinks card as stored on `event_drink_cards` (both languages,
 * issues 086 and 087). */
export interface StoredDrinkCard {
	id?: string;
	nameEn: string;
	nameFr: string;
	sections: {
		labelEn: string;
		labelFr: string;
		drinks: {
			nameEn: string;
			nameFr: string;
			descriptionEn: string | null;
			descriptionFr: string | null;
			/** Minor units of the Event's currency; null when none. */
			priceAmount: number | null;
		}[];
	}[];
	noteEn: string | null;
	noteFr: string | null;
}

/** A drink as the Drinks card renders it. */
export interface DrinkItemView {
	name: string;
	/** A quieter line under the name; empty when none. */
	description: string;
	/** « 12 € » in the Event's currency; empty when the drink has no price. */
	price: string;
}

/** A section of the Drinks card (« Au verre », « Bouteilles »…). */
export interface DrinkSectionView {
	label: string;
	drinks: DrinkItemView[];
}

/** A Drinks card as the announcement and the project page render it. */
export interface DrinksView {
	/** The card's name in the reader's language. */
	name: string;
	sections: DrinkSectionView[];
	/** The note under the sections (paid on site…); empty when none. */
	note: string;
}

/** The Event's Drinks card in the reader's language, with the same
 * French/English fallback as the rest of the page: each section's label,
 * then each drink — name, description and price on the right when set, in
 * the Event's currency. Sections without a drink are left out; a card
 * without any gives null (nothing shown). */
export function drinksViewOf(
	card: StoredDrinkCard | null | undefined,
	currency: string,
	lang: EventTimeLocale
): DrinksView | null {
	if (!card) return null;
	const sections = card.sections
		.map((section) => ({
			label: localizedText(section.labelEn, section.labelFr, lang).trim(),
			drinks: section.drinks
				.map((drink) => ({
					name: localizedText(drink.nameEn, drink.nameFr, lang).trim(),
					description: localizedText(drink.descriptionEn, drink.descriptionFr, lang).trim(),
					price: drink.priceAmount === null ? '' : formatPrice(drink.priceAmount, currency, lang),
				}))
				.filter((drink) => drink.name !== ''),
		}))
		.filter((section) => section.drinks.length > 0);
	if (sections.length === 0) return null;
	return { name: localizedText(card.nameEn, card.nameFr, lang).trim(), sections, note: localizedText(card.noteEn, card.noteFr, lang).trim() };
}

/** A Menu as the project page loads it (issue 083): raw bilingual rows. */
export interface ProjectMenuRow {
	id: string;
	nameEn: string;
	nameFr: string;
	courses?: StoredMenuCourse[] | null;
	descriptionEn?: string | null;
	descriptionFr?: string | null;
}

/** A Menu in the reader's language (issue 083). */
export interface ProjectMenu {
	name: string;
	courses: MenuCourseView[];
	note: string;
}

/** The distinct Menus a project's Services offered, in the order of their
 * first Service (Day, then lunch before dinner), each with its Courses
 * (label, then dishes) and its note, in the reader's language with the same
 * French/English fallback as the Recap. Courses without a dish are left out. */
export function projectMenusOf(
	services: ProjectMenuService[],
	menus: ProjectMenuRow[],
	lang: EventTimeLocale
): ProjectMenu[] {
	const byId = new Map(menus.map((menu) => [menu.id, menu]));
	const seen = new Set<string>();
	return [...services]
		.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'lunch' ? -1 : 1))
		.flatMap((service) => {
			if (!service.menuId || seen.has(service.menuId)) return [];
			seen.add(service.menuId);
			const menu = byId.get(service.menuId);
			if (!menu) return [];
			return [menu];
		})
		.map((menu) => ({
			name: localizedText(menu.nameEn, menu.nameFr, lang).trim(),
			courses: menuCourseViews(menu.courses ?? [], lang),
			note: localizedText(menu.descriptionEn ?? null, menu.descriptionFr ?? null, lang).trim(),
		}));
}

/** The dishes a project's band lists (issue 086): the first dish of each
 * course of its Menus in order, then the second dishes, and so on, up to
 * `max` names. Only the names; empty names are skipped. */
export function bandDishesOf(menus: { courses: { dishes: { name: string }[] }[] }[], max = 4): string[] {
	const rounds = Math.max(0, ...menus.flatMap((menu) => menu.courses.map((course) => course.dishes.length)));
	const names: string[] = [];
	for (let round = 0; round < rounds && names.length < max; round++) {
		for (const menu of menus) {
			for (const course of menu.courses) {
				const name = course.dishes[round]?.name?.trim();
				if (name && names.length < max) names.push(name);
			}
		}
	}
	return names;
}

/** The distinct Drinks cards a project's Services offered (issue 087), in
 * the order of their first Service — like `projectMenusOf`. */
export function projectDrinksOf(
	services: ProjectMenuService[],
	cards: (StoredDrinkCard & { id: string })[],
	lang: EventTimeLocale,
	currency: string
): DrinksView[] {
	const byId = new Map(cards.map((card) => [card.id, card]));
	const seen = new Set<string>();
	return [...services]
		.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === 'lunch' ? -1 : 1))
		.flatMap((service) => {
			if (!service.drinkCardId || seen.has(service.drinkCardId)) return [];
			seen.add(service.drinkCardId);
			const view = drinksViewOf(byId.get(service.drinkCardId) ?? null, currency, lang);
			return view ? [view] : [];
		});
}

/** The Portfolio project: the Recap and the Event Photos, credits, dates and venue. */
export function projectPage(
	project: Localized & {
		days?: string[] | null;
		menuServices?: ProjectMenuService[];
		menus?: ProjectMenuRow[];
		drinkServices?: ProjectMenuService[];
		drinkCards?: (StoredDrinkCard & { id: string })[];
		/** The Event's currency, for the Drinks cards' prices. */
		currency?: string | null;
	},
	locale: string | null | undefined
) {
	const lang = pageLang(locale);
	return {
		lang,
		title: text(lang, project, 'title'),
		recap: paragraphsOf(text(lang, project, 'recap')),
		menus: projectMenusOf(project.menuServices ?? [], project.menus ?? [], lang),
		drinks: projectDrinksOf(project.drinkServices ?? [], project.drinkCards ?? [], lang, project.currency ?? 'EUR'),
		dates: formatProjectDates(project.days ?? [], lang),
		city: text(lang, project, 'city') || text(lang, project, 'location'),
		venueLines: venueLinesOf(project, lang),
		curator: text(lang, project, 'curator'),
		credits: creditsOf(project.collaborators as string | null, lang),
	};
}

/** The parts of a project's page that « Sur cette page » lists (issue 089). */
export type ProjectPart = 'story' | 'menu' | 'photographs';

export function projectParts({ recap, card, gallery }: { recap: boolean; card: boolean; gallery: boolean }): ProjectPart[] {
	const parts: ProjectPart[] = [];
	if (recap) parts.push('story');
	if (card) parts.push('menu');
	if (gallery) parts.push('photographs');
	return parts;
}

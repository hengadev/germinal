import {
	bookingClosesAt,
	DEFAULT_BOOKING_WINDOW,
	type BookingWindow,
} from './booking-window';
import { capital, dateTime, longDay } from './french-dates.ts';
import {
	DEFAULT_EVENT_TIME_ZONE,
	wallClockToInstant,
} from './event-time';
import type { ServiceKind } from './event-time';
import type { EditorService } from '#lib/types/seatings-editor.ts';
import type { PricingEditorData } from '#lib/types/pricing-editor.ts';
import { lacksAltText, type MediaAltText } from './media-alt';
import { parseCollaborators, parseTimings, type CollaboratorLine, type TimingLine } from './programme-lines';
import { eventPhotosOf, visualsOf, type RoledMedia } from './event-photos';

/**
 * Event warnings (issue 038, ADR 0008) — pure, no database.
 *
 * Given a snapshot of an Event, returns what is missing for publishing:
 * each item carries a code, a French message and the editor tab that
 * fixes it. Publishing is never refused (ADR 0008) — the list warns and
 * the Admin decides; it stays visible while the Event is published.
 *
 * Inputs are plain snapshots so later issues slot items in by widening
 * them (alt text, the Portfolio's second list).
 */

/** The editor tab an item is fixed in (EventEditor's tab ids). */
export type EditorTabId =
	| 'essentiel'
	| 'lieu'
	| 'dates-seances'
	| 'tarifs'
	| 'programme'
	| 'visuels'
	| 'pratique'
	| 'apres-evenement'
	| 'portfolio';

/**
 * The Event editor tabs, in the editor's order — EventEditor's own list and
 * the tabs Draft completeness is counted over (issue 013, ADR 0010).
 */
export const EVENT_EDITOR_TABS: readonly { id: EditorTabId; title: string }[] = [
	{ id: 'essentiel', title: 'Essentiel' },
	{ id: 'lieu', title: 'Lieu' },
	{ id: 'dates-seances', title: 'Dates & séances' },
	{ id: 'tarifs', title: 'Menus & tarifs' },
	{ id: 'programme', title: 'Programme' },
	{ id: 'visuels', title: 'Visuels' },
	{ id: 'pratique', title: 'Infos pratiques' },
	{ id: 'apres-evenement', title: 'Après l’événement' },
	{ id: 'portfolio', title: 'Portfolio' },
];

/** One thing to check before publishing. */
export interface EventWarning {
	code: EventWarningCode;
	/** French admin copy, naming the Service or Seating concerned. */
	message: string;
	/** The editor tab where the item is fixed. */
	tab: EditorTabId;
	/** Which one is meant, where the message alone does not say. */
	detail?: string;
	/** The field to fill in, as the tab names it (`menu-<key>-nameEn`,
	 * `collaborator-<place>-role`…); absent: the tab is where to look. */
	field?: string;
}

/** A Menu, drinks card or Extra as the warnings read it: its names. */
export interface WarningNamed {
	/** The editor's key of it: a saved one's id. */
	key: string;
	nameFr: string;
	nameEn: string;
}

/** What the warnings read of the Menus, drinks cards and Extras on sale. */
export interface WarningNames {
	menus?: readonly WarningNamed[];
	drinkCards?: readonly WarningNamed[];
	extras?: readonly WarningNamed[];
}

export type EventWarningCode =
	| 'no-seating'
	| 'service-without-price'
	| 'service-without-menu'
	| 'menu-without-name-en'
	| 'drink-card-without-name-en'
	| 'extra-without-name-en'
	| 'incomplete-collaborator'
	| 'incomplete-timing'
	| 'missing-title-en'
	| 'missing-title-fr'
	| 'missing-description-en'
	| 'missing-description-fr'
	| 'missing-location-en'
	| 'missing-location-fr'
	| 'no-visual'
	| 'visual-without-alt'
	| 'booking-window-opens-after-close'
	// The Portfolio list (issue 045)
	| 'missing-recap-en'
	| 'missing-recap-fr'
	| 'no-event-photo'
	| 'no-event-photo-cover'
	| 'event-photo-without-alt';

/** A Service as the warnings read it: a Day's meal with its Menu and price. */
export interface WarningService {
	serviceId: string;
	/** `YYYY-MM-DD`. */
	date: string;
	kind: ServiceKind;
	menuId: string | null;
	/** Minor units; null while the price is not set (Seatings unbookable). */
	priceAmount: number | null;
}

/** A Seating as the warnings read it: only when it starts. */
export interface WarningSeating {
	startTime: Date;
}

/**
 * What the warnings need to know about an Event. Every field may be absent
 * (or null): an absent one reads as missing, so a caller that knows less
 * warns more, never less.
 */
export interface EventWarningsInput {
	titleEn?: string | null;
	titleFr?: string | null;
	descriptionEn?: string | null;
	descriptionFr?: string | null;
	locationEn?: string | null;
	locationFr?: string | null;
	/** The Event's Services; absent: none known. */
	services?: readonly WarningService[];
	/** The Event's Seatings; absent: none known. */
	seatings?: readonly WarningSeating[];
	/** The Menus, drinks cards and Extras; absent: none known. */
	menus?: readonly WarningNamed[];
	drinkCards?: readonly WarningNamed[];
	extras?: readonly WarningNamed[];
	/** The programme's lines, blank ones left out; absent: none known. */
	collaborators?: readonly CollaboratorLine[];
	timings?: readonly TimingLine[];
	/** How many Visuals (cover and gallery) the Event has. */
	visualCount?: number;
	/** How many of those Visuals lack alt text in English or in French
	 * (issue 043); absent: none known. */
	visualsWithoutAlt?: number;
	/** The Event's Booking Window; absent: the default one. */
	bookingWindow?: BookingWindow;
	/** The Event's Time Zone, to place the Booking Window's instants in
	 * the messages; absent: the default one. */
	timeZone?: string;
}

function present(value: string | null | undefined): boolean {
	return typeof value === 'string' && value.trim() !== '';
}

function kindLabel(kind: ServiceKind): string {
	return kind === 'lunch' ? 'déjeuner' : 'dîner';
}

/** `le déjeuner du jeudi 16 juillet 2026` — how a Service is named. */
function serviceLabel(service: WarningService): string {
	return `${capital(kindLabel(service.kind))} du ${longDay(service.date)}`;
}

/**
 * What is missing for publishing, in the order the editor lists it: the
 * schedule first (a Seating, prices, Menus), then the texts per language,
 * the Visuals and the Booking Window.
 */
export function eventWarnings(input: EventWarningsInput): EventWarning[] {
	const warnings: EventWarning[] = [];
	const services = input.services ?? [];
	const seatings = input.seatings ?? [];
	const zone = input.timeZone ?? DEFAULT_EVENT_TIME_ZONE;
	const window = input.bookingWindow ?? DEFAULT_BOOKING_WINDOW;

	if (seatings.length === 0) {
		warnings.push({
			code: 'no-seating',
			message: 'Aucune séance : l’événement est annoncé, mais personne ne peut réserver.',
			tab: 'dates-seances',
		});
	}

	// Six days of lunch without a price are one thing to do, not six lines.
	const without = (what: 'priceAmount' | 'menuId') => {
		const missing = services.filter((service) => service[what] === null);
		const sameKind = (service: WarningService) => missing.filter((other) => other.kind === service.kind);
		return missing
			.filter((service) => sameKind(service)[0] === service)
			.map((service) => ({ service, days: sameKind(service).length }));
	};
	for (const { service, days } of without('priceAmount')) {
		warnings.push({
			code: 'service-without-price',
			message:
				days > 1
					? `${capital(kindLabel(service.kind))} sans prix, ${days} jours : ses séances ne peuvent pas être réservées.`
					: `${serviceLabel(service)} n’a pas de prix : ses séances ne peuvent pas être réservées.`,
			tab: 'tarifs',
		});
	}
	for (const { service, days } of without('menuId')) {
		warnings.push({
			code: 'service-without-menu',
			message: days > 1 ? `${capital(kindLabel(service.kind))} sans menu, ${days} jours.` : `${serviceLabel(service)} n’a pas de menu.`,
			tab: 'tarifs',
		});
	}

	const nameless: [EventWarningCode, string, string, readonly WarningNamed[]][] = [
		['menu-without-name-en', 'Menu sans nom anglais', 'menu', input.menus ?? []],
		['drink-card-without-name-en', 'Carte des boissons sans nom anglais', 'drink', input.drinkCards ?? []],
		['extra-without-name-en', 'Supplément sans nom anglais', 'extra', input.extras ?? []],
	];
	for (const [code, message, prefix, named] of nameless) {
		// One without any name is refused by the save itself.
		for (const item of named.filter((n) => present(n.nameFr) && !present(n.nameEn))) {
			warnings.push({ code, message, tab: 'tarifs', detail: item.nameFr.trim(), field: `${prefix}-${item.key}-nameEn` });
		}
	}

	const texts: [EventWarningCode, string, boolean][] = [
		['missing-title-en', 'Titre manquant en anglais.', present(input.titleEn)],
		['missing-title-fr', 'Titre manquant en français.', present(input.titleFr)],
		['missing-description-en', 'Description manquante en anglais.', present(input.descriptionEn)],
		['missing-description-fr', 'Description manquante en français.', present(input.descriptionFr)],
		['missing-location-en', 'Lieu manquant en anglais.', present(input.locationEn)],
		['missing-location-fr', 'Lieu manquant en français.', present(input.locationFr)],
	];
	for (const [code, message, isPresent] of texts) {
		if (!isPresent) {
			warnings.push({
				code,
				message,
				tab: code.startsWith('missing-location') ? 'lieu' : 'essentiel',
			});
		}
	}

	(input.collaborators ?? []).forEach((line, i) => {
		const missing = !present(line.name) ? 'name' : !present(line.role) ? 'role' : null;
		if (!missing) return;
		warnings.push({
			code: 'incomplete-collaborator',
			message: missing === 'name' ? 'Collaborateur sans nom, absent du site' : 'Collaborateur sans rôle, absent du site',
			tab: 'programme',
			detail: (missing === 'name' ? line.role : line.name).trim(),
			field: `collaborator-${i}-${missing}`,
		});
	});
	(input.timings ?? []).forEach((line, i) => {
		const missing = !present(line.label) ? 'label' : !present(line.time) ? 'time' : null;
		if (!missing) return;
		warnings.push({
			code: 'incomplete-timing',
			message: missing === 'label' ? 'Horaire sans intitulé, absent du site' : 'Horaire sans heure, absent du site',
			tab: 'programme',
			detail: (missing === 'label' ? line.time : line.label).trim(),
			field: `timing-${i}-${missing}`,
		});
	});

	if ((input.visualCount ?? 0) === 0) {
		warnings.push({
			code: 'no-visual',
			message: 'Aucun visuel : l’événement s’affiche sans image.',
			tab: 'visuels',
		});
	}

	const withoutAlt = input.visualsWithoutAlt ?? 0;
	if (withoutAlt > 0) {
		warnings.push({
			code: 'visual-without-alt',
			message: `Visuel sans texte alternatif : ${
				withoutAlt === 1 ? 'un visuel n’a' : `${withoutAlt} visuels n’ont`
			} pas de texte alternatif en français ou en anglais.`,
			tab: 'visuels',
		});
	}

	// A Booking Window that opens after a Seating's bookings have closed
	// leaves that Seating forever unbookable (booking-window.ts's window is
	// empty for it).
	if (window.opensAt !== null) {
		const unreachable = seatings
			.filter((seating) => window.opensAt!.getTime() >= bookingClosesAt(window, seating.startTime).getTime())
			.sort((a, b) => a.startTime.getTime() - b.startTime.getTime());
		if (unreachable.length > 0) {
			// The booking window is typed on the Event's clock.
			const opens = dateTime(window.opensAt, zone);
			const closed = unreachable
				.map((seating) => dateTime(bookingClosesAt(window, seating.startTime), zone))
				.join(', ');
			const one = unreachable.length === 1;
			warnings.push({
				code: 'booking-window-opens-after-close',
				message: `Les réservations s’ouvrent le ${opens}, après la clôture ${
					one ? 'de la séance du' : 'des séances du'
				} ${closed} : ${one ? 'elle ne pourra jamais être réservée' : 'elles ne pourront jamais être réservées'}.`,
				tab: 'dates-seances',
			});
		}
	}

	return warnings;
}

// ---------------------------------------------------------------------------
// Reading the editor's page data
// ---------------------------------------------------------------------------

/** What the editor's pages know about a saved Event (a subset of the
 * Event's columns, named structurally so the module stays pure). */
export interface EditorWarningsEvent {
	titleEn: string | null;
	titleFr: string | null;
	descriptionEn: string | null;
	descriptionFr: string | null;
	locationEn: string | null;
	locationFr: string | null;
	timeZone: string;
	bookingOpensAt: Date | string | null;
	bookingClosesHoursBefore: number | null;
	/** The programme's two lists, as stored (JSON). */
	collaborators?: string | null;
	timings?: string | null;
	coverMediaId: string | null;
	coverMedia?: ({ id: string } & MediaAltText) | null;
	/** Visuals and Event Photos alike (issue 045); only the Visuals count here. */
	media?: (RoledMedia & MediaAltText)[] | null;
}

/**
 * The Event's Visuals as the warnings count them (issue 013): how many it
 * has (its cover plus its gallery) and how many of those lack alt text in
 * a language. `altOverrides` holds the alt texts saved in « Visuels » or
 * « Portfolio » since the page data was loaded, by media id.
 */
export function visualCounts(
	event: Pick<EditorWarningsEvent, 'coverMediaId' | 'coverMedia' | 'media'>,
	altOverrides: Readonly<Record<string, MediaAltText>> = {}
): { visualCount: number; visualsWithoutAlt: number } {
	const cover = event.coverMediaId ?? event.coverMedia?.id ?? null;
	// Only the Visuals announce the Event; its Event Photos are the
	// Portfolio's (issue 045).
	const visualMedia = visualsOf(event.media);
	const gallery = visualMedia.filter((medium) => medium.id !== cover);
	const visualCount = (cover !== null ? 1 : 0) + gallery.length;
	// A cover known only by its id reads as lacking alt text.
	const coverMedium =
		cover === null
			? null
			: event.coverMedia?.id === cover
				? event.coverMedia
				: (visualMedia.find((medium) => medium.id === cover) ?? { id: cover });
	const visuals = [...(coverMedium ? [coverMedium] : []), ...gallery];
	const visualsWithoutAlt = visuals.filter((medium) =>
		lacksAltText({ ...medium, ...altOverrides[medium.id] })
	).length;
	return { visualCount, visualsWithoutAlt };
}

/**
 * The warnings for a saved Event, read off its row: its texts, Booking
 * Window, Time Zone and Visuals straight from the Event, its Services and
 * Seatings as the warnings read them. The editor's `editorEventWarnings`
 * follows what is typed (Seatings as wall-clock times); the Events list
 * (issue 013) reads what is stored, Seating instants and all.
 */
export function savedEventWarnings(
	event: EditorWarningsEvent,
	services: readonly WarningService[],
	seatings: readonly WarningSeating[],
	altOverrides: Readonly<Record<string, MediaAltText>> = {},
	names: WarningNames = {}
): EventWarning[] {
	return eventWarnings({
		...names,
		collaborators: parseCollaborators(event.collaborators),
		timings: parseTimings(event.timings),
		titleEn: event.titleEn,
		titleFr: event.titleFr,
		descriptionEn: event.descriptionEn,
		descriptionFr: event.descriptionFr,
		locationEn: event.locationEn,
		locationFr: event.locationFr,
		services,
		seatings,
		...visualCounts(event, altOverrides),
		bookingWindow: {
			opensAt: event.bookingOpensAt ? new Date(event.bookingOpensAt) : null,
			closesHoursBefore: event.bookingClosesHoursBefore ?? null,
		},
		timeZone: event.timeZone,
	});
}

/** The names the warnings read off the saved « Menus & tarifs »: an Extra
 * taken off sale is not asked for its English. */
export function savedNames(
	pricing: Partial<Pick<PricingEditorData, 'menus' | 'drinkCards' | 'extras'>>
): WarningNames {
	const named = (list: readonly { id: string; nameFr: string; nameEn: string }[] = []) =>
		list.map(({ id, nameFr, nameEn }) => ({ key: id, nameFr, nameEn }));
	return {
		menus: named(pricing.menus),
		drinkCards: named(pricing.drinkCards),
		extras: named(pricing.extras?.filter((extra) => extra.active)),
	};
}

/**
 * The warnings for the Event the editor shows, read from its page data:
 * the Event's texts and Booking Window, its Seatings (« Dates & séances »,
 * typed on its clock) and each Service's Menu and price (« Menus &
 * tarifs »). `altOverrides` holds the alt texts saved in « Visuels »
 * since the page data was loaded, by media id.
 */
export function editorEventWarnings(
	event: EditorWarningsEvent,
	schedule: EditorService[],
	pricing: PricingEditorData,
	altOverrides: Readonly<Record<string, MediaAltText>> = {}
): EventWarning[] {
	const zone = event.timeZone;
	const seatings: WarningSeating[] = schedule.flatMap((service) =>
		service.seatings.map((seating) => ({
			startTime: wallClockToInstant(service.date, toMinutes(seating.start), zone),
		}))
	);
	const services: WarningService[] = pricing.services.map((service) => ({
		serviceId: service.serviceId,
		date: service.date,
		kind: service.kind,
		menuId: service.menuId,
		priceAmount: service.priceAmount,
	}));
	return savedEventWarnings(event, services, seatings, altOverrides, savedNames(pricing));
}

// ---------------------------------------------------------------------------
// The Portfolio list (issue 045)
// ---------------------------------------------------------------------------

/**
 * What the Portfolio list needs to know about an Event. As for publishing,
 * an absent field reads as missing.
 */
export interface PortfolioWarningsInput {
	recapEn?: string | null;
	recapFr?: string | null;
	/** How many Event Photos the Event has. */
	eventPhotoCount?: number;
	/** Whether one of them is the project cover. */
	hasEventPhotoCover?: boolean;
	/** How many Event Photos lack alt text in English or in French. */
	eventPhotosWithoutAlt?: number;
}

/**
 * What a Portfolio Event's project page lacks: the Recap per language,
 * Event Photos, their cover and their alt text — each fixed in the
 * « Portfolio » tab. Warnings only (ADR 0007): the one hard rule for the
 * Portfolio stays "once over" (Event access, issue 044).
 */
export function portfolioWarnings(input: PortfolioWarningsInput): EventWarning[] {
	const warnings: EventWarning[] = [];
	const add = (code: EventWarningCode, message: string) => warnings.push({ code, message, tab: 'portfolio' });

	if (!present(input.recapFr)) add('missing-recap-fr', 'Récap manquant en français.');
	if (!present(input.recapEn)) add('missing-recap-en', 'Récap manquant en anglais.');

	const count = input.eventPhotoCount ?? 0;
	if (count === 0) {
		add('no-event-photo', 'Aucune photo de l’événement : le projet s’affiche avec ses visuels d’annonce.');
	} else if (input.hasEventPhotoCover !== true) {
		add('no-event-photo-cover', 'Aucune photo de l’événement n’est choisie comme couverture du projet.');
	}

	const withoutAlt = input.eventPhotosWithoutAlt ?? 0;
	if (withoutAlt > 0) {
		add(
			'event-photo-without-alt',
			`Photo sans texte alternatif : ${
				withoutAlt === 1 ? 'une photo de l’événement n’a' : `${withoutAlt} photos de l’événement n’ont`
			} pas de texte alternatif en français ou en anglais.`
		);
	}

	return warnings;
}

/** What the editor knows about a saved Event for the Portfolio list. */
export interface EditorPortfolioEvent {
	recapEn?: string | null;
	recapFr?: string | null;
	media?: (RoledMedia & MediaAltText)[] | null;
}

/**
 * The Portfolio list for the Event the editor shows, read from its page
 * data. `altOverrides` holds the alt texts saved in « Portfolio » since
 * the page data was loaded, by media id.
 */
export function editorPortfolioWarnings(
	event: EditorPortfolioEvent,
	altOverrides: Readonly<Record<string, MediaAltText>> = {}
): EventWarning[] {
	const photos = eventPhotosOf(event.media);
	return portfolioWarnings({
		recapEn: event.recapEn,
		recapFr: event.recapFr,
		eventPhotoCount: photos.length,
		hasEventPhotoCover: photos.some((photo) => photo.isCover === true),
		eventPhotosWithoutAlt: photos.filter((photo) => lacksAltText({ ...photo, ...altOverrides[photo.id] })).length,
	});
}

// ---------------------------------------------------------------------------
// Draft completeness (issue 013, ADR 0010)
// ---------------------------------------------------------------------------

/** What is missing in one Event tab. */
export interface EventTabCompleteness {
	/** The tab, one of the editor's Event tabs. */
	tab: EditorTabId;
	/** The tab's French title, as the editor labels it. */
	title: string;
	/** What is missing in the tab; empty when it has nothing missing. */
	warnings: EventWarning[];
}

/** An Event's completeness: what is missing per tab, and how many of the
 * checked tabs have nothing missing. */
export interface EventCompleteness {
	/** The Event editor tabs, in the editor's order. */
	tabs: EventTabCompleteness[];
	/** How many checked tabs have nothing missing. */
	complete: number;
	/** How many tabs are counted: those a warning rule checks. */
	total: number;
}

/** The tabs a publishing warning can point at; Programme and Infos
 * pratiques have no rule, so counting them would only pad the score. */
const CHECKED_TABS: readonly EditorTabId[] = ['essentiel', 'lieu', 'dates-seances', 'tarifs', 'visuels'];

/** The tabs counted for a Portfolio-only Event (issue 079): the reduced
 * editor's tabs — only what its project page reads. */
const PORTFOLIO_ONLY_CHECKED_TABS: readonly EditorTabId[] = ['essentiel', 'lieu', 'dates-seances', 'portfolio'];

/** The warnings a Portfolio-only Event drops (issue 079): its booking side
 * (prices, menus, Booking Window) and what its project page doesn't show
 * (descriptions, visuals). Only the list is filtered, never the rules. */
const PORTFOLIO_ONLY_OMITTED_CODES: readonly EventWarningCode[] = [
	'service-without-price',
	'service-without-menu',
	// Extras and the programme are not in the reduced editor.
	'extra-without-name-en',
	'incomplete-collaborator',
	'incomplete-timing',
	'missing-description-en',
	'missing-description-fr',
	'no-visual',
	'visual-without-alt',
	'booking-window-opens-after-close'
];

/** A Portfolio-only Event's warnings: the list minus the omitted codes
 * (issue 079). Other Events' warnings are left unchanged by not calling it. */
export function portfolioOnlyWarnings(warnings: readonly EventWarning[]): EventWarning[] {
	return warnings.filter(({ code }) => !PORTFOLIO_ONLY_OMITTED_CODES.includes(code));
}

/**
 * Draft completeness (issue 013, ADR 0010): the editor's warnings grouped
 * by tab — what is missing in each of the editor's Event tabs — and how many
 * of the checked tabs have nothing missing (the « n/5 » the Events list
 * shows on a Draft row). Portfolio is checked only for a Portfolio Event,
 * whose warnings join the list as in the editor. The same warnings
 * « À vérifier » lists; this adds no rules of its own.
 */
export function eventCompleteness(
	warnings: readonly EventWarning[],
	{ isPortfolio = false, portfolioOnly = false }: { isPortfolio?: boolean; portfolioOnly?: boolean } = {}
): EventCompleteness {
	const tabs: EventTabCompleteness[] = EVENT_EDITOR_TABS.map(({ id, title }) => ({
		tab: id,
		title,
		warnings: warnings.filter((warning) => warning.tab === id),
	}));
	// A Portfolio-only Event counts the reduced editor's tabs, Portfolio
	// always among them (issue 079): a finished project reads 4/4.
	const checked = portfolioOnly
		? tabs.filter(({ tab }) => PORTFOLIO_ONLY_CHECKED_TABS.includes(tab))
		: tabs.filter(({ tab }) => CHECKED_TABS.includes(tab) || (isPortfolio && tab === 'portfolio'));
	return {
		tabs,
		complete: checked.filter((tab) => tab.warnings.length === 0).length,
		total: checked.length,
	};
}

/** Minutes since midnight of an `HH:MM` editor time (0 when malformed). */
function toMinutes(clock: string): number {
	const [hours, minutes] = clock.split(':').map(Number);
	return (hours || 0) * 60 + (minutes || 0);
}

import { describe, it, expect } from 'vitest';
import {
	creditsOf,
	timingsOf,
	projectParts,
	eventPage,
	formatPrice,
	paragraphsOf,
	priceLineOf,
	menuCourseViews,
	bandDishesOf,
	projectMenusOf,
	seatingStateOf,
	bookingSummaryOf,
	upcomingBookingOf,
	type PageDay,
	type PageSeating,
	type Translate,
} from '../../../src/lib/utils/event-page';

/** The key, with its values when it has any: what the page would translate.
 * Intl's no-break spaces read as plain ones. */
const t: Translate = (id, options) => (options?.values ? `${id} ${JSON.stringify(options.values)}` : id).replace(/[\u00A0\u202F]/g, ' ');
const plain = (text: string) => text.replace(/[\u00A0\u202F]/g, ' ');

function seating(overrides: Partial<PageSeating> = {}): PageSeating {
	return {
		id: 's1',
		startTime: '2027-03-12T19:00:00.000Z',
		endTime: '2027-03-12T22:00:00.000Z',
		priceAmount: 8500,
		currency: 'EUR',
		availableCapacity: 20,
		totalCapacity: 24,
		allowWaitlist: false,
		soldOut: false,
		isPast: false,
		badgeType: 'none',
		bookingRefusal: null,
		...overrides,
	};
}

function day(date: string, sessions: PageSeating[], priceAmount: number | null = 8500, menu: PageDay['services'][number]['menu'] = null): PageDay {
	return { date, services: [{ kind: 'dinner', menu, drinks: null, priceAmount, currency: 'EUR', sessions }] };
}

const event = { id: 'e1', timeZone: 'Europe/Paris', titleFr: 'Braises', titleEn: 'Embers', depositType: 'percent', depositValue: 100 };

/** The public Event page: what a visitor can do with each Seating. */
describe('seatingStateOf', () => {
	it('is open with seats to spare, limited with a few left or a Limited badge', () => {
		expect(seatingStateOf(seating())).toBe('open');
		expect(seatingStateOf(seating({ availableCapacity: 3 }))).toBe('limited');
		expect(seatingStateOf(seating({ availableCapacity: 30, totalCapacity: 100 }))).toBe('open');
		expect(seatingStateOf(seating({ availableCapacity: 20, totalCapacity: 100 }))).toBe('limited');
		expect(seatingStateOf(seating({ badgeType: 'limited' }))).toBe('limited');
		// No limit (ADR 0009): never running low.
		expect(seatingStateOf(seating({ availableCapacity: null, totalCapacity: null }))).toBe('open');
	});

	it('offers the Waitlist only when a full Seating has one open', () => {
		expect(seatingStateOf(seating({ soldOut: true, availableCapacity: 0 }))).toBe('full');
		expect(seatingStateOf(seating({ soldOut: true, availableCapacity: 0, allowWaitlist: true }))).toBe('waitlist');
		expect(seatingStateOf(seating({ soldOut: true, availableCapacity: 0, allowWaitlist: true, waitlistOpen: false }))).toBe('full');
	});

	it('follows Event access: not priced, outside the Booking Window, started', () => {
		expect(seatingStateOf(seating({ priceAmount: null }))).toBe('unpriced');
		expect(seatingStateOf(seating({ bookingRefusal: 'not-open' }))).toBe('not-open');
		expect(seatingStateOf(seating({ bookingRefusal: 'closed' }))).toBe('closed');
		expect(seatingStateOf(seating({ bookingRefusal: 'started' }))).toBe('past');
		// Not priced wins over full: no Waitlist before the price is set.
		expect(seatingStateOf(seating({ priceAmount: null, soldOut: true, allowWaitlist: true }))).toBe('unpriced');
	});
});

describe('priceLineOf', () => {
	it('says one price, the lowest of several, free, or to be announced', () => {
		expect(priceLineOf([day('2027-03-12', [seating()])], 'fr', t)).toBe('events.page.price.each {"amount":"85 €"}');
		expect(priceLineOf([day('2027-03-12', [seating()]), day('2027-03-13', [seating()], 4500)], 'en', t)).toBe(
			'events.page.price.from {"amount":"€45"}'
		);
		expect(priceLineOf([day('2027-03-12', [seating()], 0)], 'fr', t)).toBe('events.page.price.freeBooking');
		expect(priceLineOf([day('2027-03-12', [seating()], null)], 'fr', t)).toBe('events.priceToBeAnnounced');
	});
});

describe('eventPage', () => {
	it('lists Seatings in time order, whatever their badge, and marks the VIP one', () => {
		const late = seating({ id: 'late', startTime: '2027-03-12T21:00:00.000Z', badgeType: 'popular' });
		const vip = seating({ id: 'vip', startTime: '2027-03-12T18:00:00.000Z', badgeType: 'vip' });
		const page = eventPage(event, [day('2027-03-12', [late, seating(), vip])], 'fr', t);
		const seatings = page.days[0].services[0].seatings;
		expect(seatings.map((s) => s.id)).toEqual(['vip', 's1', 'late']);
		expect(seatings.map((s) => s.vip)).toEqual([true, false, false]);
		expect(seatings[0].start).toBe('19:00');
	});

	it('sums the Seatings up: open while one can be booked, then the Waitlist, then why not', () => {
		const full = seating({ id: 'full', soldOut: true, availableCapacity: 0 });
		const listed = seating({ id: 'listed', soldOut: true, availableCapacity: 0, allowWaitlist: true });
		expect(eventPage(event, [day('2027-03-12', [seating(), full])], 'fr', t).summary).toBe('open');
		expect(eventPage(event, [day('2027-03-12', [full, listed])], 'fr', t).summary).toBe('waitlist');
		expect(eventPage(event, [day('2027-03-12', [full])], 'fr', t).summary).toBe('full');
		expect(eventPage(event, [day('2027-03-12', [seating({ isPast: true })])], 'fr', t).summary).toBe('past');
		const notOpen = eventPage(event, [day('2027-03-12', [seating({ bookingRefusal: 'not-open', bookingOpensAt: '2027-03-01T09:00:00.000Z' })])], 'fr', t);
		expect(notOpen.summary).toBe('not-open');
		expect(notOpen.summaryLabel).toBe('booking.bookingOpensOn {"date":"lundi 1 mars 2027 à 10:00"}');
	});

	it('shows a Menu served at several Services once, saying where', () => {
		const course = (...dishes: string[]) => ({
			labelFr: '',
			labelEn: '',
			dishes: dishes.map((fr, d) => ({
				nameFr: fr,
				nameEn: '',
				descriptionFr: null,
				descriptionEn: null,
				alternative: false,
				noteFr: null,
				noteEn: null,
			})),
		});
		const menu = {
			nameFr: 'Feu de bois',
			nameEn: 'Wood fire',
			courses: [course('Huîtres', 'Velouté'), course('Agneau'), course('Poire')],
			descriptionFr: 'Accord mets et vins en option',
			descriptionEn: null,
		};
		const page = eventPage(event, [day('2027-03-12', [seating()], 8500, menu), day('2027-03-13', [seating({ id: 's2' })], 8500, menu)], 'fr', t);
		expect(page.menus).toHaveLength(1);
		expect(page.menus[0].courses.map((c) => c.dishes.map((dish) => dish.name))).toEqual([['Huîtres', 'Velouté'], ['Agneau'], ['Poire']]);
		expect(page.menus[0].note).toBe('Accord mets et vins en option');
		expect(page.menus[0].services).toHaveLength(2);
	});

	it('says what is paid online when a Deposit is taken', () => {
		const withDeposit = { ...event, depositType: 'percent', depositValue: 30 };
		const page = eventPage(withDeposit, [day('2027-03-12', [seating()])], 'fr', t);
		expect(page.days[0].services[0].depositNote).toMatch(/^events\.depositPerGuest \{"amount":"25,50 €"\}$/);
		expect(page.conditions[0]).toBe(page.days[0].services[0].depositNote);
	});
});

describe('hero', () => {
	it('is the announcement video when one is set, with the cover as its poster', () => {
		const withVideo = {
			...event,
			coverMedia: { url: 'https://cdn.test/cover.webp' },
			coverVideo: { type: 'video', url: 'https://cdn.test/annonce.mp4' },
			coverVideoPortrait: true,
		};
		expect(eventPage(withVideo, [], 'fr', t).hero).toEqual({
			type: 'video',
			src: 'https://cdn.test/annonce.mp4',
			poster: 'https://cdn.test/cover.webp',
			shape: 'portrait',
			hasName: false,
		});
	});

	it('is the cover image, landscape, marked when it letters in the name', () => {
		const withCover = {
			...event,
			coverMedia: { url: 'https://cdn.test/cover.webp' },
			coverShowsTitle: true,
		};
		expect(eventPage(withCover, [], 'fr', t).hero).toEqual({
			type: 'image',
			src: 'https://cdn.test/cover.webp',
			poster: null,
			shape: 'landscape',
			hasName: true,
		});
		expect(eventPage({ ...withCover, coverShowsTitle: false }, [], 'fr', t).hero?.hasName).toBe(false);
	});

	it('is null without a video or a cover image', () => {
		expect(eventPage(event, [], 'fr', t).hero).toBeNull();
	});
});

describe('page text', () => {
	it('splits paragraphs on blank lines', () => {
		expect(paragraphsOf('Un.\n\n  Deux.\n\n\n')).toEqual(['Un.', 'Deux.']);
	});

	it('links a Collaborator who is a Talent and leaves half-written ones out', () => {
		expect(creditsOf(JSON.stringify([{ name: 'Léa', role: 'Cheffe', talentId: 't1' }, { name: ' ' }, { name: 'Max' }]), 'fr')).toEqual([
			{ name: 'Léa', role: 'Cheffe', href: '/talents/t1' },
		]);
		expect(creditsOf('not json', 'fr')).toEqual([]);
	});

	it('gives a role and a time label their English, else the French', () => {
		const collaborators = JSON.stringify([
			{ name: 'Léa', role: 'Cheffe', roleEn: 'Chef' },
			{ name: 'Max', role: 'Fleuriste', roleEn: '' },
		]);
		expect(creditsOf(collaborators, 'en').map((c) => c.role)).toEqual(['Chef', 'Fleuriste']);
		expect(creditsOf(collaborators, 'fr').map((c) => c.role)).toEqual(['Cheffe', 'Fleuriste']);

		const timings = JSON.stringify([
			{ label: 'Dîner', time: '20 h', labelEn: 'Dinner' },
			{ label: 'Accueil', time: '19 h' },
			{ label: 'Sans heure', time: ' ' },
			{ label: '', time: '23 h' },
		]);
		expect(timingsOf(timings, 'en')).toEqual([
			{ label: 'Dinner', time: '20 h' },
			{ label: 'Accueil', time: '19 h' },
		]);
		expect(timingsOf(timings, 'fr').map((t) => t.label)).toEqual(['Dîner', 'Accueil']);
	});

	it('drops the cents of a whole price', () => {
		expect(plain(formatPrice(8500, 'EUR', 'fr'))).toBe('85 €');
		expect(formatPrice(8550, 'EUR', 'en')).toBe('€85.50');
	});
});

describe('projectMenusOf', () => {
	const menu = (id: string, nameEn: string, nameFr = nameEn) => ({
		id,
		nameEn,
		nameFr,
		courses: [
			{ labelEn: 'Starter', labelFr: 'Entrée', dishes: [{ nameEn: 'Broth', nameFr: 'Bouillon', descriptionEn: null, descriptionFr: null, alternative: false, noteEn: null, noteFr: null }] },
			{ labelEn: 'Dessert', labelFr: 'Dessert', dishes: [] },
			{ labelEn: '', labelFr: '', dishes: [{ nameEn: '', nameFr: '', descriptionEn: null, descriptionFr: null, alternative: false, noteEn: null, noteFr: null }] },
		],
		descriptionEn: 'Wine included',
		descriptionFr: 'Vin compris',
	});

	it('returns each distinct Menu once, ordered by Day then lunch before dinner', () => {
		const services = [
			{ date: '2025-06-02', kind: 'dinner' as const, menuId: 'b' },
			{ date: '2025-06-01', kind: 'dinner' as const, menuId: 'b' },
			{ date: '2025-06-01', kind: 'lunch' as const, menuId: 'a' },
			{ date: '2025-06-03', kind: 'lunch' as const, menuId: null },
		];
		const names = projectMenusOf(services, [menu('a', 'A'), menu('b', 'B')], 'fr').map((m) => m.name);
		expect(names).toEqual(['A', 'B']);
	});

	it('localizes labels, dishes and the note with the French/English fallback', () => {
		const [fr, en] = ['fr', 'en'].map((lang) => projectMenusOf([{ date: '2025-06-01', kind: 'lunch', menuId: 'a' }], [menu('a', 'Menu', 'Carte')], lang as 'fr' | 'en')[0]);
		expect(fr.courses).toEqual([{ label: 'Entrée', dishes: [{ name: 'Bouillon', description: '', alternative: false, note: '' }] }]);
		expect(fr.note).toBe('Vin compris');
		expect(en.courses).toEqual([{ label: 'Starter', dishes: [{ name: 'Broth', description: '', alternative: false, note: '' }] }]);
		expect(en.note).toBe('Wine included');
	});

	it('falls back to the other language and drops empty Courses', () => {
		const onlyFr = { id: 'a', nameEn: '', nameFr: 'Carte', courses: [{ labelEn: '', labelFr: 'Entrée', dishes: [{ nameEn: '', nameFr: 'Bouillon', descriptionEn: null, descriptionFr: null, alternative: false, noteEn: null, noteFr: null }] }], descriptionEn: null, descriptionFr: 'Vin compris' };
		const m = projectMenusOf([{ date: '2025-06-01', kind: 'dinner', menuId: 'a' }], [onlyFr], 'en')[0];
		expect(m).toEqual({ name: 'Carte', courses: [{ label: 'Entrée', dishes: [{ name: 'Bouillon', description: '', alternative: false, note: '' }] }], note: 'Vin compris' });
	});

	it('shows nothing without Menus', () => {
		expect(projectMenusOf([{ date: '2025-06-01', kind: 'lunch', menuId: null }], [], 'fr')).toEqual([]);
	});
});

describe('menuCourseViews', () => {
	const dish = (nameFr: string, over: Record<string, unknown> = {}) => ({
		nameFr,
		nameEn: '',
		descriptionFr: null,
		descriptionEn: null,
		alternative: false,
		noteFr: null,
		noteEn: null,
		...over,
	});

	it('reads dishes served together, alternatives with and without a note, and missing descriptions', () => {
		const views = menuCourseViews(
			[
				{
					labelFr: 'Entrée',
					labelEn: '',
					dishes: [
						dish('Huîtres', { descriptionFr: 'De Normandie' }),
						dish('Velouté', { alternative: true, noteFr: 'Options sans gluten', noteEn: 'Gluten-free options' }),
						dish('Ravioles'),
						dish('Velouté de potimarron', { alternative: true }),
					],
				},
			],
			'fr'
		);
		expect(views).toEqual([
			{
				label: 'Entrée',
				dishes: [
					{ name: 'Huîtres', description: 'De Normandie', alternative: false, note: '' },
					{ name: 'Velouté', description: '', alternative: true, note: 'Options sans gluten' },
					{ name: 'Ravioles', description: '', alternative: false, note: '' },
					{ name: 'Velouté de potimarron', description: '', alternative: true, note: '' },
				],
			},
		]);
	});

	it('drops dishes without a name, Courses left empty, and never reads the first dish as an alternative', () => {
		const views = menuCourseViews(
			[
				{ labelFr: 'Plat', labelEn: '', dishes: [dish('', { alternative: true, noteFr: 'Note' }), dish('Agneau')] },
				{ labelFr: 'Dessert', labelEn: '', dishes: [dish('')] },
			],
			'fr'
		);
		expect(views).toEqual([{ label: 'Plat', dishes: [{ name: 'Agneau', description: '', alternative: false, note: '' }] }]);
	});
});

describe('projectParts', () => {
	it('lists the parts the project has, in page order', () => {
		expect(projectParts({ recap: true, card: true, gallery: true })).toEqual(['story', 'menu', 'photographs']);
		expect(projectParts({ recap: true, card: false, gallery: true })).toEqual(['story', 'photographs']);
	});

	it('gives nothing for a project with no part', () => {
		expect(projectParts({ recap: false, card: false, gallery: false })).toEqual([]);
	});
});

describe('bandDishesOf', () => {
	const course = (...names: string[]) => ({ dishes: names.map((name) => ({ name })) });

	it('lists nothing without a Menu', () => {
		expect(bandDishesOf([])).toEqual([]);
	});

	it('takes the first dish of each course, then the second ones', () => {
		const menus = [{ courses: [course('Soupe', 'Salade'), course('Tarte', 'Risotto')] }];
		expect(bandDishesOf(menus)).toEqual(['Soupe', 'Tarte', 'Salade', 'Risotto']);
	});

	it('takes one dish per course of a one-course menu, up to four', () => {
		expect(bandDishesOf([{ courses: [course('Pain', 'Beurre', 'Sel')] }])).toEqual(['Pain', 'Beurre', 'Sel']);
		expect(bandDishesOf([{ courses: [course('A', 'B', 'C', 'D', 'E')] }])).toEqual(['A', 'B', 'C', 'D']);
	});

	it('goes through several courses in order and stops at four', () => {
		const menus = [{ courses: [course('Entrée'), course('Plat'), course('Dessert')] }];
		expect(bandDishesOf(menus)).toEqual(['Entrée', 'Plat', 'Dessert']);
		const long = [{ courses: [course('E1', 'E2'), course('P1'), course('D1'), course('F1')] }];
		expect(bandDishesOf(long)).toEqual(['E1', 'P1', 'D1', 'F1']);
	});

	it('continues into the second menu after the first one', () => {
		const menus = [{ courses: [course('Entrée')] }, { courses: [course('Poisson', 'Viande')] }];
		expect(bandDishesOf(menus)).toEqual(['Entrée', 'Poisson', 'Viande']);
	});

	it('keeps the menus in order over two menus of several courses', () => {
		const menus = [
			{ courses: [course('A1', 'A2'), course('B1')] },
			{ courses: [course('C1'), course('D1', 'D2')] }
		];
		expect(bandDishesOf(menus)).toEqual(['A1', 'B1', 'C1', 'D1']);
		expect(bandDishesOf(menus, 6)).toEqual(['A1', 'B1', 'C1', 'D1', 'A2', 'D2']);
	});
});

describe('bookingSummaryOf', () => {
	const one = (state: 'open' | 'limited' | 'waitlist' | 'full' | 'not-open' | 'closed' | 'unpriced' | 'past') => ({
		state,
		bookable: state === 'open' || state === 'limited',
	});

	it('is open as soon as one Seating is bookable', () => {
		expect(bookingSummaryOf([one('full'), one('limited')])).toBe('open');
	});

	it('is not-open before a Booking Window, then waitlist, full, closed, unpriced', () => {
		expect(bookingSummaryOf([one('closed'), one('not-open')])).toBe('not-open');
		expect(bookingSummaryOf([one('full'), one('waitlist')])).toBe('waitlist');
		expect(bookingSummaryOf([one('full'), one('full')])).toBe('full');
		expect(bookingSummaryOf([one('closed'), one('closed')])).toBe('closed');
		expect(bookingSummaryOf([one('unpriced')])).toBe('unpriced');
	});

	it('is past when every Seating is over', () => {
		expect(bookingSummaryOf([one('past')])).toBe('past');
		expect(bookingSummaryOf([])).toBe('past');
	});
});

describe('upcomingBookingOf', () => {
	const day = (sessions: PageSeating[]): PageDay => ({
		date: '2027-03-12',
		services: [
			{ kind: 'dinner', menu: null, drinks: null, priceAmount: 8500, currency: 'EUR', sessions },
		],
	});

	it('opens at the first not-open Seating, and summarises the schedule', () => {
		const opensAt = '2027-03-01T09:00:00.000Z';
		const result = upcomingBookingOf([
			day([seating({ id: 'a', bookingRefusal: 'closed' }), seating({ id: 'b', bookingRefusal: 'not-open', bookingOpensAt: opensAt })]),
		]);
		expect(result).toEqual({ summary: 'not-open', opensAt });
	});

	it('has no opening date when nothing is to open, and is open when a Seating is bookable', () => {
		expect(upcomingBookingOf([day([seating()])])).toEqual({ summary: 'open', opensAt: null });
		expect(upcomingBookingOf([day([seating({ soldOut: true, availableCapacity: 0 })])])).toEqual({ summary: 'full', opensAt: null });
	});
});

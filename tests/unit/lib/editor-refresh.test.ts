// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { adoptSavedExtras, adoptSavedMenus, adoptSavedSeatings, followPickedMeals, keepEdits, samePrices } from '#lib/utils/editor-refresh.ts';

describe('keepEdits', () => {
	it('a field left as it was sent takes the saved value (generated English)', () => {
		const sent = { titleEn: '', descriptionEn: '' };
		const saved = { titleEn: 'Garden dinner', descriptionEn: 'A dinner.' };
		expect(keepEdits(sent, { ...sent }, saved)).toEqual(saved);
	});

	it('a field changed since the save started keeps what the Admin typed', () => {
		const sent = { titleEn: '', descriptionEn: '' };
		const current = { titleEn: 'Dinner in the gar', descriptionEn: '' };
		const saved = { titleEn: 'Garden dinner', descriptionEn: 'A dinner.' };
		expect(keepEdits(sent, current, saved)).toEqual({ titleEn: 'Dinner in the gar', descriptionEn: 'A dinner.' });
	});

	it('a field typed back to what was sent counts as untouched', () => {
		const sent = { titleEn: 'Dinner' };
		expect(keepEdits(sent, { titleEn: 'Dinner' }, { titleEn: 'Dinner' })).toEqual({ titleEn: 'Dinner' });
	});

	it('leaves its arguments alone', () => {
		const sent = { titleEn: '' };
		const current = { titleEn: '' };
		keepEdits(sent, current, { titleEn: 'Dinner' });
		expect(current).toEqual({ titleEn: '' });
	});
});

function seating(key: number, id: string | null, titleEn = '') {
	return { key, id, titleEn, descriptionEn: '', reservationCount: 0, soldSeats: 0, start: '12:00' };
}

describe('adoptSavedSeatings', () => {
	const placeholderOf = (date: string, kind: string) => `ph-${date}-${kind}`;

	it('a meal and Seatings just saved take their ids, keeping what was typed since', () => {
		const sent = [{ serviceId: 'ph-1', date: '2026-11-02', kind: 'lunch', seatings: [seating(1, null), seating(2, 's-old')] }];
		const drafts = structuredClone(sent);
		drafts[0].seatings[0].start = '12:30';
		drafts[0].seatings[1].titleEn = 'Chef’s tab';
		drafts[0].seatings.push(seating(3, null));
		const saved = [{
			serviceId: 'svc-1', date: '2026-11-02', kind: 'lunch',
			seatings: [{ ...seating(90, 's-new', 'Lunch'), soldSeats: 0 }, { ...seating(91, 's-old', 'Lunch'), soldSeats: 4, reservationCount: 2 }],
		}];

		adoptSavedSeatings(drafts, sent, saved, { 'svc-1': ['s-new', 's-old'] }, placeholderOf);

		expect(drafts[0].serviceId).toBe('svc-1');
		expect(drafts[0].seatings.map((s) => [s.key, s.id])).toEqual([[1, 's-new'], [2, 's-old'], [3, null]]);
		// Typed since: kept. Not typed since: the generated English.
		expect(drafts[0].seatings[0]).toMatchObject({ start: '12:30', titleEn: 'Lunch' });
		expect(drafts[0].seatings[1]).toMatchObject({ titleEn: 'Chef’s tab', soldSeats: 4, reservationCount: 2 });
	});

	it('a meal picked since the save started stays new; one removed by the save becomes new again', () => {
		const sent = [{ serviceId: 'svc-1', date: '2026-11-02', kind: 'lunch', seatings: [seating(1, 's-1')] }];
		const drafts = [
			{ serviceId: 'svc-gone', date: '2026-11-01', kind: 'dinner', seatings: [seating(5, 's-gone')] },
			{ serviceId: 'ph-2026-11-03-dinner', date: '2026-11-03', kind: 'dinner', seatings: [seating(6, null)] },
		];
		adoptSavedSeatings(drafts, sent, [{ serviceId: 'svc-1', date: '2026-11-02', kind: 'lunch', seatings: [seating(9, 's-1')] }], {}, placeholderOf);
		expect(drafts.map((d) => d.serviceId)).toEqual(['ph-2026-11-01-dinner', 'ph-2026-11-03-dinner']);
		expect(drafts[0].seatings[0].id).toBeNull();
	});

	it('without ids from the server, Seatings already saved keep theirs and new ones stay new', () => {
		const sent = [{ serviceId: 'svc-1', date: '2026-11-02', kind: 'lunch', seatings: [seating(1, 's-1'), seating(2, null)] }];
		const drafts = structuredClone(sent);
		adoptSavedSeatings(drafts, sent, [{ serviceId: 'svc-1', date: '2026-11-02', kind: 'lunch', seatings: [seating(9, 's-1')] }], undefined, placeholderOf);
		expect(drafts[0].seatings.map((s) => s.id)).toEqual(['s-1', null]);
	});
});

describe('adoptSavedMenus', () => {
	const menu = (key: string, id: string | null, nameEn = '') => ({ key, id, nameFr: 'Menu', nameEn, descriptionEn: '' });

	it('a Menu just created takes its id and its generated English, unless edited since', () => {
		const sent = [menu('new-1', null), menu('new-2', null)];
		const menus = structuredClone(sent);
		menus[1].nameEn = 'Tasting';
		menus.push(menu('new-3', null));
		const saved = [menu('m-1', 'm-1', 'Menu'), menu('m-2', 'm-2', 'Menu')];
		adoptSavedMenus(menus, sent, saved, { 'new-1': 'm-1', 'new-2': 'm-2' });
		expect(menus.map((m) => [m.key, m.id, m.nameEn])).toEqual([['new-1', 'm-1', 'Menu'], ['new-2', 'm-2', 'Tasting'], ['new-3', null, '']]);
	});

	it('each dish of a Course takes its generated English, matched past the ones not written yet', () => {
		const dish = (key: number, fr: string, en = '', over: Record<string, unknown> = {}) => ({
			key,
			nameFr: fr,
			nameEn: en,
			alternative: false,
			descriptionEn: null,
			noteEn: null,
			...over,
		});
		const sent = [
			{
				...menu('m-1', 'm-1'),
				courses: [
					{ key: 1, labelEn: '', dishes: [dish(10, '')] },
					{ key: 2, labelEn: '', dishes: [dish(20, 'Huîtres', '', { descriptionEn: '' }), dish(21, ''), dish(22, 'Velouté', '', { alternative: true, noteEn: '' })] },
				],
			},
		];
		const menus = structuredClone(sent);
		menus[0].courses[1].dishes[0].nameEn = 'Oysters, our way';
		const saved = [
			{
				...menu('m-1', 'm-1'),
				courses: [{ labelEn: 'Starter', dishes: [dish(0, 'Huîtres', 'Oysters', { descriptionEn: 'From Normandy' }), dish(0, 'Velouté', 'Soup', { alternative: true, noteEn: 'Gluten-free options' })] }],
			},
		];
		adoptSavedMenus(menus, sent, saved, undefined);
		expect(menus[0].courses[1].labelEn).toBe('Starter');
		expect(menus[0].courses[1].dishes.map((d) => d.nameEn)).toEqual(['Oysters, our way', '', 'Soup']);
		expect(menus[0].courses[0].dishes[0].nameEn).toBe('');
		expect(menus[0].courses[1].dishes[0].descriptionEn).toBe('From Normandy');
		expect(menus[0].courses[1].dishes[2].noteEn).toBe('Gluten-free options');
	});
});

describe('adoptSavedExtras', () => {
	const extra = (key: string, id: string | null, nameEn = '') => ({ key, id, nameFr: 'Pain', nameEn, descriptionEn: '' });

	it('an Extra just created takes its id and its generated English, unless edited since', () => {
		const sent = [extra('new-1', null), extra('new-2', null), extra('e-3', 'e-3', 'Bread')];
		const extras = structuredClone(sent);
		extras[1].nameEn = 'Sourdough';
		extras.push(extra('new-4', null));
		const saved = [extra('e-1', 'e-1', 'Loaf'), extra('e-2', 'e-2', 'Loaf'), extra('e-3', 'e-3', 'Bread')];
		adoptSavedExtras(extras, sent, saved, { 'new-1': 'e-1', 'new-2': 'e-2' });
		expect(extras.map((e) => [e.key, e.id, e.nameEn])).toEqual([
			['new-1', 'e-1', 'Loaf'],
			['new-2', 'e-2', 'Sourdough'],
			['e-3', 'e-3', 'Bread'],
			['new-4', null, ''],
		]);
	});
});

describe('followPickedMeals', () => {
	const dinner = (day: number, price: number | null = null, serviceId = `id-${day}`) => ({ serviceId, date: `2027-01-${day}`, kind: 'dinner', seatingCount: 1, legacySeatings: [] as unknown[], price });
	const on = (...days: number[]) => days.map((day) => ({ date: `2027-01-${day}`, kind: 'dinner' }));
	const usual = ({ date }: { date: string }) => ({ ...dinner(Number(date.slice(8)), 72, ''), seatingCount: 0 });
	const listed = (services: ReturnType<typeof dinner>[] | null) => services?.map((service) => [service.serviceId, service.price]);

	it('keeps the same list when the same meals are picked, taking the counts just saved', () => {
		const current = [dinner(22, 45)];
		expect(followPickedMeals(current, on(22), [{ ...dinner(22), seatingCount: 2 }], new Map(), usual)).toBeNull();
		expect(current[0]).toMatchObject({ price: 45, seatingCount: 2 });
	});

	it('lists a meal as soon as it is picked, under an id of its own until it is saved', () => {
		const current = [dinner(22, 45)];
		const next = followPickedMeals(current, on(22, 29), [dinner(22)], new Map(), usual)!;
		expect(listed(next)).toEqual([['id-22', 45], ['new:2027-01-29:dinner', 72]]);

		expect(followPickedMeals(next, on(22, 29), [dinner(22), dinner(29)], new Map(), usual)).toBeNull();
		expect(listed(next)).toEqual([['id-22', 45], ['id-29', 72]]);
	});

	it('gives a meal picked again the price it had, as a new one once its removal is saved', () => {
		const aside = new Map<string, ReturnType<typeof dinner>>();
		const without = followPickedMeals([dinner(22, 45), dinner(24, 120)], on(22), [dinner(22), dinner(24)], aside, usual)!;
		expect(listed(without)).toEqual([['id-22', 45]]);

		const back = followPickedMeals(without, on(22, 24), [dinner(22), dinner(24)], new Map(aside), usual);
		expect(listed(back)).toEqual([['id-22', 45], ['id-24', 120]]);
		const backLater = followPickedMeals(without, on(22, 24), [dinner(22)], aside, usual);
		expect(listed(backLater)).toEqual([['id-22', 45], ['new:2027-01-24:dinner', 120]]);
	});

	it('takes a meal saved elsewhere as it was saved', () => {
		const next = followPickedMeals([dinner(22, 45)], on(22, 29), [dinner(22, 45), dinner(29, 60)], new Map(), usual);
		expect(listed(next)).toEqual([['id-22', 45], ['id-29', 60]]);
	});
});

describe('samePrices', () => {
	const form = (services: { serviceId: string; priceAmount: number | null }[], menus: string[] = [], extras = '[]') =>
		JSON.stringify([['pricing', JSON.stringify({ menus, services })], ['extras', extras]]);
	const [a, b] = [{ serviceId: 'a', priceAmount: 7200 }, { serviceId: 'b', priceAmount: 7200 }];

	it('does not count a meal taken away as a change of the prices', () => {
		expect(samePrices(form([a, b]), form([a]))).toBe(true);
	});

	it('sees a new meal, a new price, and any other change of the tab', () => {
		expect(samePrices(form([a]), form([a, b]))).toBe(false);
		expect(samePrices(form([a, b]), form([{ ...a, priceAmount: 8000 }]))).toBe(false);
		expect(samePrices(form([a, b]), form([a], ['Menu du fournil']))).toBe(false);
		expect(samePrices(form([a, b]), form([a], [], '[1]'))).toBe(false);
	});
});

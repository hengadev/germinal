import { describe, expect, it } from 'vitest';
import {
	EMPTY_MEAL,
	Programme,
	type Kind,
	type MealPlan,
	type ScheduleSource,
} from '#lib/components/admin/schedule/programme.svelte.ts';

/** A source over plain meals, keyed `date:kind`. */
function sourceOf(meals: Record<string, Partial<MealPlan>>): ScheduleSource & { meals: Record<string, MealPlan> } {
	const all: Record<string, MealPlan> = {};
	for (const [key, meal] of Object.entries(meals)) all[key] = { ...EMPTY_MEAL, ...meal };
	return {
		meals: all,
		get days() {
			return [...new Set(Object.keys(all).map((key) => key.split(':')[0]))].sort();
		},
		meal(date: string, kind: Kind) {
			return all[`${date}:${kind}`] ?? { ...EMPTY_MEAL };
		},
		write(date, kind, field, value) {
			const key = `${date}:${kind}`;
			all[key] = { ...(all[key] ?? EMPTY_MEAL), [field]: value };
		},
	};
}

const dinner = (starts: string[], extra: Partial<MealPlan> = {}): Partial<MealPlan> => ({ served: true, starts, duration: 120, ...extra });

describe('Programme', () => {
	it('reads the programme from what most Days share, and the rest as exceptions', () => {
		const source = sourceOf({
			'2027-03-11:dinner': dinner(['19:00', '21:30']),
			'2027-03-12:dinner': dinner(['19:00', '21:30']),
			'2027-03-13:dinner': dinner(['18:30']),
		});
		const programme = new Programme(source, 'seances');

		expect(programme.plan.dinner.starts).toEqual(['19:00', '21:30']);
		expect(programme.plan.lunch.served).toBe(false);
		expect(programme.customDays()).toEqual(['2027-03-13']);
		expect(programme.differences('2027-03-13', 'dinner')).toEqual(['starts']);
	});

	it('changes the Days that follow the programme, not the exceptions', () => {
		const source = sourceOf({
			'2027-03-11:dinner': dinner(['19:00']),
			'2027-03-12:dinner': dinner(['19:00']),
			'2027-03-13:dinner': dinner(['18:30']),
		});
		const programme = new Programme(source, 'seances');

		programme.setProgramme('dinner', 'duration', 150);
		programme.setProgramme('dinner', 'starts', ['19:00', '21:30']);

		expect(source.meals['2027-03-11:dinner'].starts).toEqual(['19:00', '21:30']);
		expect(source.meals['2027-03-12:dinner'].duration).toBe(150);
		expect(source.meals['2027-03-13:dinner'].starts).toEqual(['18:30']);
		// The duration was not an exception there: it follows.
		expect(source.meals['2027-03-13:dinner'].duration).toBe(150);
	});

	it('renames a start time on the Days that follow, keeping the Seating', () => {
		const source = sourceOf({
			'2027-03-11:dinner': dinner(['19:00']),
			'2027-03-12:dinner': dinner(['19:00']),
		});
		const renames: string[] = [];
		source.renameStart = (date, _kind, from, to) => {
			renames.push(`${date} ${from}→${to}`);
			source.write(date, 'dinner', 'starts', [to]);
		};
		const programme = new Programme(source, 'seances');

		programme.renameStart(null, 'dinner', '19:00', '19:30');

		expect(programme.plan.dinner.starts).toEqual(['19:30']);
		expect(renames).toEqual(['2027-03-11 19:00→19:30', '2027-03-12 19:00→19:30']);
	});

	it('makes an exception of selected Days, and resets it to the programme', () => {
		const source = sourceOf({
			'2027-03-11:dinner': dinner(['19:00'], { capacity: null }),
			'2027-03-12:dinner': dinner(['19:00'], { capacity: null }),
		});
		const programme = new Programme(source, 'seances');

		programme.selection(['2027-03-12'], 'dinner').set('capacity', 40);
		expect(programme.customDays()).toEqual(['2027-03-12']);

		programme.reset('2027-03-12');
		expect(source.meals['2027-03-12:dinner'].capacity).toBeNull();
		expect(programme.customDays()).toEqual([]);
	});

	it('gives a meal served again the programme’s times', () => {
		const source = sourceOf({
			'2027-03-11:dinner': dinner(['19:00']),
			'2027-03-12:dinner': dinner(['19:00']),
			'2027-03-13:dinner': { served: false },
		});
		const programme = new Programme(source, 'seances');
		expect(programme.differences('2027-03-13', 'dinner')).toEqual(['served']);

		programme.reset('2027-03-13', 'dinner');

		expect(source.meals['2027-03-13:dinner']).toMatchObject({ served: true, starts: ['19:00'], duration: 120 });
	});

	it('prices: a meal not served is no exception', () => {
		const source = sourceOf({
			'2027-03-11:lunch': { served: true, menu: 'm1', price: 65 },
			'2027-03-12:lunch': { served: true, menu: 'm1', price: 65 },
			'2027-03-13:lunch': { served: true, menu: 'm2', price: 55 },
		});
		const programme = new Programme(source, 'tarifs');

		expect(programme.plan.lunch).toMatchObject({ menu: 'm1', price: 65 });
		expect(programme.differences('2027-03-13', 'lunch')).toEqual(['menu', 'price']);
		expect(programme.differences('2027-03-11', 'dinner')).toEqual([]);
	});

	it('reads again which meals are usual when the Days change, and nothing else', () => {
		const source = sourceOf({
			'2027-03-11:dinner': { served: true, menu: 'm1', price: 72 },
			'2027-03-12:dinner': { served: true, menu: 'm1', price: 72 },
		});
		const programme = new Programme(source, 'tarifs');
		expect(programme.plan.lunch.served).toBe(false);

		// Lunch comes on both Days, and both dinners take a price of their own.
		for (const day of ['2027-03-11', '2027-03-12']) {
			source.meals[`${day}:lunch`] = { ...EMPTY_MEAL, served: true };
			source.meals[`${day}:dinner`].price = 90;
		}
		programme.reinferServed();
		expect(programme.plan.lunch.served).toBe(true);
		expect(programme.plan.dinner).toMatchObject({ served: true, menu: 'm1', price: 72 });

		// Every Day is taken away before others are picked: they will be dinners at 72 €.
		for (const key of Object.keys(source.meals)) delete source.meals[key];
		programme.reinferServed();
		expect(programme.plan.dinner).toMatchObject({ served: true, menu: 'm1', price: 72 });
	});

	it('badges a Seating time once for every Day that follows, not for an exception', () => {
		const vip = { titleFr: '', titleEn: '', descriptionFr: '', descriptionEn: '', badge: 'vip' as const };
		const custom = { ...vip, badge: 'none' as const, titleFr: 'Soirée jazz' };
		const source = sourceOf({
			'2027-03-11:dinner': dinner(['19:00', '21:30']),
			'2027-03-12:dinner': dinner(['19:00', '21:30']),
			'2027-03-13:dinner': dinner(['19:00', '21:30'], { seatings: { '21:30': custom } }),
		});
		const programme = new Programme(source, 'seances');

		programme.setSeatingInfo(null, 'dinner', '21:30', vip);

		expect(source.meals['2027-03-11:dinner'].seatings['21:30'].badge).toBe('vip');
		expect(source.meals['2027-03-13:dinner'].seatings['21:30']).toEqual(custom);
		expect(programme.customDays()).toEqual(['2027-03-13']);
		expect(programme.differences('2027-03-13', 'dinner')).toEqual(['seatings']);
	});
});

describe('Programme, a value typed key by key', () => {
	const days = ['2027-03-11', '2027-03-12', '2027-03-13'];
	const own = days[2];

	/** Three Days serving both meals; the last one has its `own` values. */
	function programmeOf(facet: 'seances' | 'tarifs', followed: Partial<MealPlan>, mine: Partial<MealPlan>) {
		const meals: Record<string, Partial<MealPlan>> = {};
		for (const day of days) {
			for (const kind of ['lunch', 'dinner']) {
				meals[`${day}:${kind}`] = { ...dinner(['19:00']), ...followed, ...(day === own ? mine : {}) };
			}
		}
		const source = sourceOf(meals);
		return { source, programme: new Programme(source, facet) };
	}

	it.each([
		['the price', 'tarifs', 'price', 60, 7, [7, 72]],
		['the price, erased then typed again', 'tarifs', 'price', 60, 7, [6, null, 7, 72]],
		['the seats', 'seances', 'capacity', 60, 12, [1, 12, 120]],
		['the seats, erased then typed again', 'seances', 'capacity', 60, 12, [null, 1, 12, 120]],
		['the length, with the arrows', 'seances', 'duration', 90, 105, [105, 120]],
		['the Menu, with the arrows', 'tarifs', 'menu', 'm1', 'm2', ['m2', 'm3']],
		['the Drinks card, with the arrows', 'tarifs', 'drinks', '', 'd1', ['d1', 'd2']],
		['the sale, ticked twice', 'seances', 'published', true, false, [false, true]],
		['the waitlist, ticked twice', 'seances', 'waitlist', false, true, [true, false]],
	] as const)('%s: the Day with its own keeps it, the others follow', (_, facet, field, usual, mine, keys) => {
		for (const kind of ['lunch', 'dinner'] as const) {
			const { source, programme } = programmeOf(facet, { [field]: usual }, { [field]: mine });
			programme.holdFollowers(new EventTarget());

			for (const value of keys) {
				programme.setProgramme(kind, field, value);
				expect(source.meals[`${days[0]}:${kind}`][field]).toBe(value);
				expect(source.meals[`${days[1]}:${kind}`][field]).toBe(value);
				expect(source.meals[`${own}:${kind}`][field]).toBe(mine);
				expect(programme.differences(own, kind)).toEqual(value === mine ? [] : [field]);
			}
		}
	});

	it('keeps a meal not served on its Day, the programme’s unticked and ticked again', () => {
		const { source, programme } = programmeOf('seances', {}, { served: false });
		programme.holdFollowers(new EventTarget());

		programme.setProgramme('dinner', 'served', false);
		programme.setProgramme('dinner', 'served', true);

		expect(source.meals[`${days[0]}:dinner`].served).toBe(true);
		expect(source.meals[`${own}:dinner`].served).toBe(false);
	});

	it('keeps the followers of each field and meal apart', () => {
		const { source, programme } = programmeOf('tarifs', { price: 60 }, { price: 7 });
		programme.holdFollowers(new EventTarget());

		programme.setProgramme('lunch', 'price', 7);
		programme.setProgramme('dinner', 'price', 7);
		programme.setProgramme('lunch', 'menu', 'm1');
		programme.setProgramme('lunch', 'price', 72);
		programme.setProgramme('dinner', 'price', 72);

		for (const kind of ['lunch', 'dinner']) {
			expect(source.meals[`${days[0]}:${kind}`].price).toBe(72);
			expect(source.meals[`${own}:${kind}`].price).toBe(7);
		}
		expect(source.meals[`${own}:lunch`].menu).toBe('m1');
	});

	it('lets a Day that ends up equal follow, once the field is left', () => {
		const { source, programme } = programmeOf('tarifs', { price: 60 }, { price: 7 });
		programme.holdFollowers(new EventTarget());
		programme.setProgramme('dinner', 'price', 7);
		expect(programme.differences(own, 'dinner')).toEqual([]);
		programme.releaseFollowers();

		programme.holdFollowers(new EventTarget());
		programme.setProgramme('dinner', 'price', 8);

		expect(source.meals[`${own}:dinner`].price).toBe(8);
	});

	it('keeps them for the same field taking the keyboard again, not for another', () => {
		const { source, programme } = programmeOf('tarifs', { price: 60 }, { price: 7 });
		const field = new EventTarget();
		programme.holdFollowers(field);
		programme.setProgramme('dinner', 'price', 7);
		programme.holdFollowers(field);
		programme.setProgramme('dinner', 'price', 72);
		expect(source.meals[`${own}:dinner`].price).toBe(7);

		programme.setProgramme('dinner', 'price', 7);
		programme.holdFollowers(new EventTarget());
		programme.setProgramme('dinner', 'price', 9);
		expect(source.meals[`${own}:dinner`].price).toBe(9);
	});

	it('takes a value written without the keyboard as before', () => {
		const { source, programme } = programmeOf('tarifs', { price: 60 }, { price: 7 });

		programme.setProgramme('dinner', 'price', 7);
		programme.setProgramme('dinner', 'price', 72);

		expect(source.meals[`${own}:dinner`].price).toBe(72);
	});

	it('leaves a Day its own hour while the programme’s goes through it', () => {
		const { source, programme } = programmeOf('seances', {}, { starts: ['02:00'] });
		programme.holdFollowers(new EventTarget());

		programme.renameStart(null, 'dinner', '19:00', '02:00');
		programme.renameStart(null, 'dinner', '02:00', '20:00');

		expect(source.meals[`${days[0]}:dinner`].starts).toEqual(['20:00']);
		expect(source.meals[`${own}:dinner`].starts).toEqual(['02:00']);
	});

	it('leaves a Seating its own description while the programme’s goes through it', () => {
		const info = (descriptionFr: string) => ({ titleFr: '', titleEn: '', descriptionFr, descriptionEn: '', badge: 'none' as const });
		const { source, programme } = programmeOf('seances', {}, { seatings: { '19:00': info('Jazz') } });
		programme.holdFollowers(new EventTarget());

		for (const text of ['J', 'Jazz', 'Jazz et vin', '', 'Vin']) {
			programme.setSeatingInfo(null, 'dinner', '19:00', info(text));
			expect(source.meals[`${days[0]}:dinner`].seatings['19:00'].descriptionFr).toBe(text);
			expect(source.meals[`${own}:dinner`].seatings['19:00'].descriptionFr).toBe('Jazz');
		}
	});
});

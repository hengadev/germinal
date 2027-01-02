import { describe, it, expect } from 'vitest';
import { creditsByTalent, creditLine, withLine, type CreditEvent } from '#lib/utils/talent-credits.ts';

const T1 = 'talent-1';
const T2 = 'talent-2';

function event(id: string, startDate: string, opts: Partial<CreditEvent> & { talents?: string[] } = {}): CreditEvent {
	const { talents = [], ...rest } = opts;
	return {
		id,
		titleEn: `EN ${id}`,
		titleFr: `FR ${id}`,
		startDate: new Date(startDate),
		endDate: new Date(startDate),
		timeZone: 'Europe/Paris',
		isPortfolio: true,
		collaborators: JSON.stringify(
			talents.map((talentId, i) => ({ talentId, name: `Name ${i} ${talentId}`, role: `Role ${i}` })),
		),
		coverMedia: null,
		...rest,
	};
}

describe('creditsByTalent', () => {
	it('returns nothing when no Event credits a Talent', () => {
		expect(creditsByTalent([event('a', '2026-01-01T00:00:00Z')])).toEqual({});
	});

	it('orders to-come credits first (soonest), then past ones (latest first)', () => {
		const result = creditsByTalent([
			event('past-old', '2026-01-01T00:00:00Z', { talents: [T1] }),
			event('past-new', '2026-06-01T00:00:00Z', { talents: [T1], isPortfolio: true }),
			event('later', '2027-03-01T00:00:00Z', { talents: [T1], isPortfolio: false }),
			event('sooner', '2027-02-01T00:00:00Z', { talents: [T1], isPortfolio: false }),
		]);
		expect(result[T1].map((c) => c.eventId)).toEqual(['sooner', 'later', 'past-new', 'past-old']);
		expect(result[T1].map((c) => c.upcoming)).toEqual([true, true, false, false]);
	});

	it('gives the Talent role and the other Collaborators names, keeping the Talent id', () => {
		const result = creditsByTalent([
			event('e', '2026-05-01T00:00:00Z', { talents: [T1, T2] }),
		]);
		const credit = result[T2][0];
		expect(credit.role).toBe('Role 1');
		expect(credit.others).toEqual([`Name 0 ${T1}`]);
		expect(result[T1][0].others).toEqual([`Name 1 ${T2}`]);
	});

	it('keeps the cover and the titles, and drops the collaborators without a name', () => {
		const result = creditsByTalent([
			event('e', '2026-05-01T00:00:00Z', {
				talents: [T1],
				coverMedia: { url: '/a.jpg', type: 'image', altEn: 'alt', altFr: null, id: 'x' } as CreditEvent['coverMedia'],
				collaborators: JSON.stringify([
					{ talentId: T1, name: 'Margaux', role: 'Cook' },
					{ talentId: null, name: ' ', role: 'Nobody' },
					{ name: 'Studio', role: 'Partner' },
				]),
			}),
		]);
		const credit = result[T1][0];
		expect(credit.cover).toEqual({ url: '/a.jpg', type: 'image', altEn: 'alt', altFr: null });
		expect(credit.titleFr).toBe('FR e');
		expect(credit.others).toEqual(['Studio']);
	});

	it('reads broken JSON as no credits', () => {
		const result = creditsByTalent([{ ...event('e', '2026-05-01T00:00:00Z'), collaborators: '{oops' }]);
		expect(result).toEqual({});
	});
});

describe('withLine and creditLine', () => {
	// A translator double: the French sentences, for the keys the lines read.
	const words = (id: string, options?: { values?: Record<string, string | number> }) => {
		const v = options?.values ?? {};
		switch (id) {
			case 'talents.page.with':
				return `avec ${v.names}`;
			case 'talents.page.and':
				return 'et';
			case 'talents.andOthers':
				return `et ${v.count} autre${v.count === 1 ? '' : 's'}`;
			default:
				return id;
		}
	};

	it('is empty when the Talent is alone on the project', () => {
		expect(withLine([], words)).toBe('');
		expect(creditLine('Cuisine', [], words)).toBe('Cuisine');
	});

	it('joins up to three names with a final « et »', () => {
		expect(withLine(['Paul Arnaud'], words)).toBe('avec Paul Arnaud');
		expect(withLine(['Inès Morel', 'Paul Arnaud'], words)).toBe('avec Inès Morel et Paul Arnaud');
		expect(withLine(['Inès Morel', 'Paul Arnaud', 'Antoine Lacaze'], words)).toBe(
			'avec Inès Morel, Paul Arnaud et Antoine Lacaze'
		);
		expect(creditLine('Cuisine', ['Inès Morel', 'Paul Arnaud', 'Antoine Lacaze'], words)).toBe(
			'Cuisine · avec Inès Morel, Paul Arnaud et Antoine Lacaze'
		);
	});

	it('names three, then counts the rest', () => {
		expect(withLine(['A', 'B', 'C', 'D'], words)).toBe('avec A, B, C et 1 autre');
		expect(withLine(['A', 'B', 'C', 'D', 'E'], words)).toBe('avec A, B, C et 2 autres');
	});
});

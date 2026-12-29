// @vitest-environment node
import { plain } from '../../../src/lib/utils/french-dates';
import { describe, it, expect } from 'vitest';
import {
	changedElsewhere,
	discardConsequence,
	heldNotice,
	modifiedTabs,
	modifiedTabsLabel,
	newMealLines,
	quoteList,
	saveAllReport,
	saveAllToast,
	saveConsequence,
	tabOfUnit,
} from '#lib/utils/editor-held.ts';

const TABS = [
	{ id: 'essentiel', title: 'Essentiel' },
	{ id: 'lieu', title: 'Lieu' },
	{ id: 'dates-seances', title: 'Dates & séances' },
	{ id: 'tarifs', title: 'Menus & tarifs' },
	{ id: 'portfolio', title: 'Portfolio' },
];

describe('tabOfUnit', () => {
	it('a unit is its tab, or the tab before the colon', () => {
		expect(tabOfUnit('lieu')).toBe('lieu');
		expect(tabOfUnit('portfolio:recap')).toBe('portfolio');
	});
});

describe('modifiedTabs', () => {
	it('lists the tabs holding unsaved changes, in the editor order', () => {
		const units = { tarifs: 'dirty', essentiel: 'failed', lieu: 'clean', 'dates-seances': 'saved' } as const;
		expect(modifiedTabs(units, TABS).map((tab) => tab.id)).toEqual(['essentiel', 'tarifs']);
	});

	it('counts a tab with several modified forms once', () => {
		const units = { 'portfolio:recap': 'dirty', 'portfolio:event-photos': 'invalid' } as const;
		expect(modifiedTabs(units, TABS)).toEqual([{ id: 'portfolio', title: 'Portfolio' }]);
	});

	it('counts a tab being saved as still modified', () => {
		expect(modifiedTabs({ lieu: 'saving' }, TABS).map((tab) => tab.id)).toEqual(['lieu']);
	});

	it('is empty when nothing is held', () => {
		expect(modifiedTabs({ lieu: 'clean', essentiel: 'saved' }, TABS)).toEqual([]);
	});
});

describe('modifiedTabsLabel', () => {
	it('agrees with the count', () => {
		expect(modifiedTabsLabel(1)).toBe('1 onglet modifié');
		expect(modifiedTabsLabel(3)).toBe('3 onglets modifiés');
	});
});

describe('quoteList', () => {
	it('quotes and joins titles the French way', () => {
		expect(quoteList([])).toBe('');
		expect(quoteList(['Lieu'])).toBe('« Lieu »');
		expect(quoteList(['Lieu', 'Visuels'])).toBe('« Lieu » et « Visuels »');
		expect(quoteList(['A', 'B', 'C'])).toBe('« A », « B » et « C »');
	});
});

describe('newMealLines', () => {
	const meal = (day: number, price: number | null, kind: 'lunch' | 'dinner' = 'dinner') => ({ date: `2027-01-${day}`, kind, price });
	const lines = (...meals: ReturnType<typeof meal>[]) => newMealLines(meals, 'EUR').map((line) => line.replace(/\s/g, ' '));

	it('names the day of a meal added alone, and its price', () => {
		expect(lines(meal(29, 72))).toEqual(['Dîner du vendredi 29 janvier : 72,00 € par convive']);
		expect(lines(meal(30, 45.5, 'lunch'))).toEqual(['Déjeuner du samedi 30 janvier : 45,50 € par convive']);
	});

	it('counts the meals added at the same price, apart from the others', () => {
		expect(lines(meal(28, 72), meal(28, 45, 'lunch'), meal(29, 72), meal(30, 95))).toEqual([
			'2 dîners ajoutés : 72,00 € par convive',
			'Déjeuner du jeudi 28 janvier : 45,00 € par convive',
			'Dîner du samedi 30 janvier : 95,00 € par convive',
		]);
	});

	it('says when a meal is free, or has no price and so cannot be booked', () => {
		expect(lines(meal(29, 0), meal(30, 0))).toEqual(['2 dîners ajoutés : gratuits']);
		expect(lines(meal(29, 0))).toEqual(['Dîner du vendredi 29 janvier : gratuit']);
		expect(lines(meal(29, null))).toEqual(['Dîner du vendredi 29 janvier : sans prix, donc pas réservable']);
		expect(lines(meal(28, null, 'lunch'), meal(29, null, 'lunch'))).toEqual(['2 déjeuners ajoutés : sans prix, donc pas réservables']);
	});

	it('has nothing to say when no meal is added', () => {
		expect(lines()).toEqual([]);
	});
});

describe('saveAllReport', () => {
	it('splits saved and unsaved tabs, in the editor order, keeping the reasons', () => {
		const report = saveAllReport(
			[
				{ id: 'essentiel', outcome: { ok: true } },
				{ id: 'dates-seances', outcome: { ok: false, reason: 'invalid', message: 'Une séance chevauche la suivante.' } },
				{ id: 'tarifs', outcome: { ok: true } },
			],
			TABS
		);
		expect(report.saved.map((tab) => tab.id)).toEqual(['essentiel', 'tarifs']);
		expect(report.unsaved).toEqual([
			{ id: 'dates-seances', title: 'Dates & séances', message: 'Une séance chevauche la suivante.' },
		]);
	});

	it('a tab is saved only if every form of it is', () => {
		const report = saveAllReport(
			[
				{ id: 'portfolio:recap', outcome: { ok: true } },
				{ id: 'portfolio:event-photos', outcome: { ok: false, reason: 'failed' } },
			],
			TABS
		);
		expect(report.saved).toEqual([]);
		expect(report.unsaved).toEqual([{ id: 'portfolio', title: 'Portfolio' }]);
	});

	it('a unit not sent counts as not saved', () => {
		const report = saveAllReport([{ id: 'lieu', outcome: { ok: false, reason: 'cancelled' } }], TABS);
		expect(report.unsaved.map((tab) => tab.id)).toEqual(['lieu']);
	});
});

describe('saveAllToast', () => {
	it('one success when every tab saved', () => {
		const toast = saveAllToast({ saved: [TABS[0], TABS[1]], unsaved: [] });
		expect(toast.level).toBe('success');
	});

	it('one error naming the tabs not saved, and those that were', () => {
		const toast = saveAllToast({ saved: [TABS[0]], unsaved: [TABS[2], TABS[3]] });
		expect(toast.level).toBe('error');
		expect(toast.message).toBe(
			'Non enregistré : « Dates & séances » et « Menus & tarifs ». Leurs modifications sont conservées. Enregistré : « Essentiel ».'
		);
	});

	it('speaks of one tab in the singular', () => {
		expect(saveAllToast({ saved: [], unsaved: [TABS[1]] }).message).toBe(
			'Non enregistré : « Lieu ». Ses modifications sont conservées.'
		);
	});
});

describe('changedElsewhere', () => {
	it('says the hour on the clock of the Event', () => {
		const now = '2099-01-10T17:00:00.000Z';
		expect(plain(changedElsewhere('2099-01-10T16:47:12.345Z', now))).toBe(
			'Cet événement a été modifié sur un autre écran à 17 h 47.'
		);
		expect(plain(changedElsewhere('2099-01-10T08:05:00.000Z', now))).toMatch(/écran à 9 h 05\.$/);
	});

	it('says the day too when the page has stayed open since', () => {
		// 23 h 30 in Paris on the 9th, read the next morning.
		expect(plain(changedElsewhere('2099-01-09T22:30:00.000Z', '2099-01-10T08:00:00.000Z'))).toBe(
			'Cet événement a été modifié sur un autre écran le 9 janvier à 23 h 30.'
		);
	});
});

describe('discardConsequence', () => {
	it('names the tabs that go back to the version online', () => {
		expect(discardConsequence([TABS[0], TABS[3]])).toBe('Essentiel, Menus & tarifs reviennent à la version en ligne.');
		expect(discardConsequence([TABS[1]])).toBe('Lieu revient à la version en ligne.');
	});

	it('does not say that the Brief is online', () => {
		const brief = { id: 'brief', title: 'Brief' };
		expect(discardConsequence([brief])).toBe('Brief revient à la version enregistrée.');
		expect(discardConsequence([TABS[0], brief])).toBe('Essentiel, Brief reviennent à la version enregistrée.');
	});
});

describe('the Brief, which only the team reads', () => {
	const [essentiel] = TABS;
	const brief = { id: 'brief', title: 'Brief' };

	it('is never said to be online', () => {
		const said = [
			saveConsequence([brief]),
			heldNotice([brief]),
			saveAllToast({ saved: [brief], unsaved: [] }).message,
			saveAllToast({ saved: [essentiel, brief], unsaved: [] }).message,
		];
		expect(said).toEqual([
			'Le brief est destiné au staff : les visiteurs ne le voient pas.',
			'Le staff ne voit rien avant l’enregistrement.',
			'Modifications enregistrées.',
			'Modifications enregistrées.',
		]);
	});

	it('is set apart when it is saved with a tab that visitors read', () => {
		expect(saveConsequence([essentiel, brief])).toBe(
			'Elles deviennent aussitôt visibles des visiteurs et des détenteurs d’un billet, sauf le brief, destiné au staff.'
		);
		expect(saveConsequence([essentiel])).toBe('Elles deviennent aussitôt visibles des visiteurs et des détenteurs d’un billet.');
		expect(heldNotice([essentiel, brief])).toBe('Rien n’est visible en ligne avant l’enregistrement.');
	});
});

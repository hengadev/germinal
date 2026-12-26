import { describe, it, expect } from 'vitest';
import { eventWarnings, portfolioOnlyWarnings, savedNames } from '../../../src/lib/utils/event-warnings';
import { liveEditorWarnings, type SavedEditorValues } from '../../../src/lib/utils/event-warnings-live';
import { adoptLineEnglish, parseCollaborators, parseTimings } from '../../../src/lib/utils/programme-lines';

const CODES = new Set([
	'menu-without-name-en',
	'drink-card-without-name-en',
	'extra-without-name-en',
	'incomplete-collaborator',
	'incomplete-timing',
]);
const unfinished = <W extends { code: string }>(list: W[]) => list.filter((w) => CODES.has(w.code));

const collaborator = (name: string, role: string) => ({ talentId: '', name, role, roleEn: '' });
const timing = (label: string, time: string) => ({ label, time, labelEn: '' });

describe('eventWarnings — Menus, drinks cards and Extras without an English name', () => {
	it('asks for each one and names its field', () => {
		const warnings = eventWarnings({
			menus: [{ key: 'm1', nameFr: 'Menu du chef', nameEn: ' ' }],
			drinkCards: [{ key: 'c1', nameFr: 'Boissons', nameEn: '' }],
			extras: [{ key: 'x1', nameFr: 'Accord vins', nameEn: '' }],
		});
		expect(unfinished(warnings)).toEqual([
			{ code: 'menu-without-name-en', message: 'Menu sans nom anglais', tab: 'tarifs', detail: 'Menu du chef', field: 'menu-m1-nameEn' },
			{ code: 'drink-card-without-name-en', message: 'Carte des boissons sans nom anglais', tab: 'tarifs', detail: 'Boissons', field: 'drink-c1-nameEn' },
			{ code: 'extra-without-name-en', message: 'Supplément sans nom anglais', tab: 'tarifs', detail: 'Accord vins', field: 'extra-x1-nameEn' },
		]);
	});

	it('says nothing of one with its English name, or with no name at all', () => {
		const menus = [
			{ key: 'a', nameFr: 'Menu', nameEn: 'Menu' },
			{ key: 'b', nameFr: '', nameEn: '' },
		];
		expect(unfinished(eventWarnings({ menus }))).toEqual([]);
	});

	it('leaves an Extra taken off sale alone', () => {
		const extra = { id: 'x', nameFr: 'Kit', nameEn: '', active: false };
		expect(savedNames({ extras: [extra as never] }).extras).toEqual([]);
	});
});

describe('eventWarnings — half-written programme lines', () => {
	it('says what each line lacks, by its place among the written ones', () => {
		const warnings = eventWarnings({
			collaborators: [collaborator('Maison Dupont', ''), collaborator('Léa', 'Cheffe'), collaborator('', 'Fleuriste')],
			timings: [timing('Dîner', ''), timing('', '19 h 00')],
		});
		expect(unfinished(warnings).map((w) => [w.message, w.detail, w.field])).toEqual([
			['Collaborateur sans rôle, absent du site', 'Maison Dupont', 'collaborator-0-role'],
			['Collaborateur sans nom, absent du site', 'Fleuriste', 'collaborator-2-name'],
			['Horaire sans heure, absent du site', 'Dîner', 'timing-0-time'],
			['Horaire sans intitulé, absent du site', '19 h 00', 'timing-1-label'],
		]);
	});

	it('is dropped with the Extras for a Portfolio-only Event, the Menus kept', () => {
		const warnings = eventWarnings({
			menus: [{ key: 'm', nameFr: 'Menu', nameEn: '' }],
			extras: [{ key: 'x', nameFr: 'Kit', nameEn: '' }],
			timings: [timing('Dîner', '')],
		});
		expect(unfinished(portfolioOnlyWarnings(warnings)).map((w) => w.code)).toEqual(['menu-without-name-en']);
	});
});

describe('liveEditorWarnings — what is being written', () => {
	const saved = {
		event: {
			titleEn: null,
			titleFr: null,
			descriptionEn: null,
			descriptionFr: null,
			locationEn: null,
			locationFr: null,
			timeZone: 'Europe/Paris',
			bookingOpensAt: null,
			bookingClosesHoursBefore: null,
			coverMediaId: null,
			collaborators: JSON.stringify([{ name: 'Léa', role: '' }]),
		},
		schedule: [],
		pricing: { services: [], menus: [{ id: 'm', nameFr: 'Menu', nameEn: '', courses: [], descriptionEn: null, descriptionFr: null }] },
	} satisfies SavedEditorValues;

	it('reads the saved data while the tabs hold nothing', () => {
		expect(unfinished(liveEditorWarnings(saved).publishing).map((w) => w.code)).toEqual(['menu-without-name-en', 'incomplete-collaborator']);
	});

	it('follows the tabs', () => {
		const { publishing } = liveEditorWarnings(saved, {
			pricing: { services: [], menus: [{ key: 'm', nameFr: 'Menu', nameEn: 'Menu' }] },
			programme: { collaborators: [collaborator('Léa', 'Cheffe')], timings: [] },
		});
		expect(unfinished(publishing)).toEqual([]);
	});
});

describe('programme lines', () => {
	it('keeps half-written lines and drops empty ones', () => {
		expect(parseCollaborators(JSON.stringify([{ name: 'Léa' }, { name: ' ', role: '' }, 'Studio A']))).toEqual([collaborator('Léa', '')]);
		expect(parseTimings(JSON.stringify([{ time: '19 h' }, {}]))).toEqual([timing('', '19 h')]);
		expect(parseTimings('nope')).toEqual([]);
	});

	it('takes the English a save made, keeping one typed since', () => {
		const lines = [
			{ key: 1, roleEn: '' },
			{ key: 2, roleEn: 'Typed since' },
		];
		adoptLineEnglish(lines, [{ key: 1, roleEn: '' }, { key: 2, roleEn: '' }], [{ roleEn: 'Chef' }, { roleEn: 'Florist' }], 'roleEn');
		expect(lines.map((l) => l.roleEn)).toEqual(['Chef', 'Typed since']);
	});
});

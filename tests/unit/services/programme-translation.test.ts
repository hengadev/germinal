import { describe, it, expect, vi } from 'vitest';
import { fillProgrammeEnglish } from '../../../src/lib/server/services/programme-translation';
import type { Translator } from '../../../src/lib/server/services/translator';

const translator = () => vi.fn<Translator>(async (texts) => texts.map((text) => `EN(${text})`));
const lines = (list: unknown[]) => JSON.stringify(list);
const who = (name: string, role: string, roleEn = '') => ({ talentId: '', name, role, roleEn });
const when = (label: string, time: string, labelEn = '') => ({ label, time, labelEn });

describe('fillProgrammeEnglish', () => {
	it('translates new roles and time labels', async () => {
		const { value } = await fillProgrammeEnglish(
			{ collaborators: lines([who('Léa', 'Cheffe'), who('Max', '')]), timings: lines([when('Dîner', '20 h')]) },
			{},
			translator()
		);
		expect(JSON.parse(value.collaborators!)).toEqual([who('Léa', 'Cheffe', 'EN(Cheffe)'), who('Max', '')]);
		expect(JSON.parse(value.timings!)).toEqual([when('Dîner', '20 h', 'EN(Dîner)')]);
	});

	it('keeps an English typed for the same French, follows a changed French, and follows a line that moved', async () => {
		const stored = {
			collaborators: lines([who('Léa', 'Cheffe', 'Head chef'), who('Max', 'Fleuriste', 'Florist')]),
			timings: lines([when('Accueil', '19 h', 'Welcome'), when('Dîner', '20 h', 'Supper')]),
		};
		const translate = translator();
		const { value } = await fillProgrammeEnglish(
			{
				// Léa's line was removed; Accueil was renamed.
				collaborators: lines([who('Max', 'Fleuriste', 'Florist')]),
				timings: lines([when('Apéritif', '19 h', 'Welcome'), when('Dîner', '20 h', 'Supper')]),
			},
			stored,
			translate
		);
		expect(JSON.parse(value.collaborators!)).toEqual([who('Max', 'Fleuriste', 'Florist')]);
		expect(JSON.parse(value.timings!).map((t: { labelEn: string }) => t.labelEn)).toEqual(['EN(Apéritif)', 'Supper']);
		expect(translate.mock.calls.flatMap(([texts]) => texts)).toEqual(['Apéritif']);
	});

	it('keeps what was typed without a translator, and leaves a list not posted alone', async () => {
		const { value } = await fillProgrammeEnglish({ collaborators: lines([who('Léa', 'Cheffe', 'Chef')]) }, {}, null);
		expect(JSON.parse(value.collaborators!)).toEqual([who('Léa', 'Cheffe', 'Chef')]);
		expect('timings' in value).toBe(false);
	});

	it('leaves the English blank when the translation fails', async () => {
		const result = await fillProgrammeEnglish({ timings: lines([when('Dîner', '20 h')]) }, {}, async () => {
			throw new Error('down');
		});
		expect(result.translationFailed).toBe(true);
		expect(JSON.parse(result.value.timings!)).toEqual([when('Dîner', '20 h')]);
	});
});

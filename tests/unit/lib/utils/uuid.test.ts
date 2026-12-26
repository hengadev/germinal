import { describe, expect, it } from 'vitest';
import { isUuid } from '#lib/utils/uuid.ts';

const ID = '097da27c-745e-457f-8f87-1129df90a32e';

describe('isUuid', () => {
	it('knows an id, in small letters or in capitals', () => {
		expect(isUuid(ID)).toBe(true);
		expect(isUuid(ID.toUpperCase())).toBe(true);
	});

	it.each([
		['nothing', ''],
		['a word', 'nouveau'],
		['cut at the end', ID.slice(0, -1)],
		['cut at the start', ID.slice(1)],
		['something after it', `${ID}.`],
		['something before it', `:${ID}`],
		['no dashes', ID.replaceAll('-', '')],
		['a letter that no id has', ID.replace('c', 'g')],
	])('not an id: %s', (_, id) => {
		expect(isUuid(id)).toBe(false);
	});
});

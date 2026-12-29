import { describe, expect, it } from 'vitest';
import { placeFor } from '../../../src/lib/utils/tab-strip.svelte.ts';

describe('where a line of tabs has to be for the open one to be seen', () => {
	const box = (at: number) => ({ at, width: 358 });

	it('stays where it is when the tab is already whole', () => {
		expect(placeFor({ start: 300, width: 90 }, box(100))).toBe(100);
	});

	it('moves only as much as needed, on either side, and keeps the tab out of the fade', () => {
		expect(placeFor({ start: 900, width: 90 }, box(0))).toBe(680);
		expect(placeFor({ start: 300, width: 90 }, box(900))).toBe(252);
	});

	it('never goes before the first tab', () => {
		expect(placeFor({ start: 0, width: 90 }, box(500))).toBe(0);
		expect(placeFor({ start: 0, width: 90 }, box(0))).toBe(0);
	});

	it('shows the beginning of a tab too wide for the screen', () => {
		expect(placeFor({ start: 500, width: 400 }, box(0))).toBe(452);
	});
});

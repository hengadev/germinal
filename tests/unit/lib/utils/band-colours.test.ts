// @vitest-environment node
/**
 * Issue 085 — a project's band colours: a dark tint takes off-white text, a
 * light tint takes ink, and no tint or an invalid value falls back to ink.
 */
import { describe, expect, it } from 'vitest';
import { bandColours, relativeLuminance } from '#lib/utils/band-colours.ts';

describe('bandColours', () => {
	it('falls back to ink with white text when there is no tint', () => {
		expect(bandColours(null)).toEqual({ background: '#171717', text: '#ffffff', rule: 'rgb(255 255 255 / 0.3)' });
		expect(bandColours(undefined).background).toBe('#171717');
	});

	it('falls back to ink for an invalid string', () => {
		expect(bandColours('red').background).toBe('#171717');
		expect(bandColours('#12345').text).toBe('#ffffff');
		expect(bandColours('#gggggg').background).toBe('#171717');
	});

	it('uses the tint with warm off-white text on a dark tint', () => {
		const colours = bandColours('#17100B');
		expect(colours.background).toBe('#17100b');
		expect(colours.text).toBe('#fbefe2');
		expect(colours.rule).toBe('rgb(251 239 226 / 0.3)');
	});

	it('uses ink text on a light tint', () => {
		const colours = bandColours('#f5e6c8');
		expect(colours.background).toBe('#f5e6c8');
		expect(colours.text).toBe('#171717');
		expect(colours.rule).toBe('rgb(23 23 23 / 0.3)');
	});

	it('treats the bordeaux board tint as dark', () => {
		expect(bandColours('#4a0e1a').text).toBe('#fbefe2');
	});
});

describe('relativeLuminance', () => {
	it('is 0 for black and 1 for white', () => {
		expect(relativeLuminance([0, 0, 0])).toBe(0);
		expect(relativeLuminance([255, 255, 255])).toBeCloseTo(1, 5);
	});
});

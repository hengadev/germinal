// The frame that follows the keyboard is a shadow, which the high contrast setting of Windows
// removes. It needs an outline, which that setting colours.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const CSS = readFileSync(join(process.cwd(), 'src/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const OUTLINE = 'outline: 2px solid transparent !important;';

describe('the outline of what has the keyboard', () => {
	it('is there, unseen, on every control', () => {
		const rule = CSS.slice(CSS.indexOf('*:not(body):not(.focus-override) {'));
		expect(rule.slice(rule.indexOf('&:focus-visible {'), rule.indexOf('}'))).toContain(OUTLINE);
	});

	it('has no colour to fade from when the keyboard arrives', () => {
		expect(CSS).toMatch(/\*:not\(body\):not\(\.focus-override\) \{\s*outline: 2px none transparent !important;/);
	});

	it('is on what stands for a hidden control', () => {
		expect(CSS).toMatch(/input\.peer:focus-visible \+ \* \{\s*outline: 2px solid transparent !important;/);
	});
});

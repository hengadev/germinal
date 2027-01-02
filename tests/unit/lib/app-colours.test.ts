// The secondary texts of the two apps were too pale to be read without effort. The values are
// read from src/app.css itself, so that a later change of a variable is computed again.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const CSS = read('src/app.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** The variables that the rule with exactly this selector declares. */
function declared(selector: string): Record<string, string> {
	const rule = new RegExp(`(?:^|[{};])\\s*${selector.replace(/\./g, '\\.')}\\s*\\{([^{}]*)\\}`, 'g');
	const found = [...CSS.matchAll(rule)];
	if (!found.length) throw new Error(`No rule « ${selector} » in app.css`);
	return Object.fromEntries(
		found.flatMap(([, body]) => [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]))
	);
}

// An element of `.back-office` takes its own declarations over those it inherits from <html>.
const THEMES = {
	light: { ...declared(':root'), ...declared('.back-office') },
	dark: {
		...declared(':root'),
		...declared('.dark'),
		...declared('.back-office'),
		...declared('.dark .back-office')
	}
};

type Colour = { rgb: number[]; alpha: number };

function parse(value: string): Colour {
	const match = /^hsla?\(\s*([\d.]+)[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[/,]\s*([\d.]+))?\s*\)$/.exec(value);
	if (!match) throw new Error(`Not a colour this test reads: ${value}`);
	const [h, s, l, alpha] = [match[1], match[2], match[3], match[4] ?? '1'].map(Number);
	const chroma = (s / 100) * Math.min(l / 100, 1 - l / 100);
	const channel = (n: number) => {
		const k = (n + h / 30) % 12;
		return 255 * (l / 100 - chroma * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
	};
	return { rgb: [channel(0), channel(8), channel(4)], alpha };
}

/** What is seen of a colour that lets its ground through. */
const over = ({ rgb, alpha }: Colour, ground: Colour): Colour => ({
	rgb: rgb.map((c, i) => alpha * c + (1 - alpha) * ground.rgb[i]),
	alpha: 1
});

function luminance({ rgb }: Colour): number {
	const [r, g, b] = rgb.map((c) => {
		const v = c / 255;
		return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(text: Colour, ground: Colour): number {
	const [light, dark] = [luminance(over(text, ground)), luminance(ground)].sort((a, b) => b - a);
	return (light + 0.05) / (dark + 0.05);
}

// White, the pale grey of the blocks and of a chosen row, and the darker grey under a pointer.
const GROUNDS = ['--background', '--background-alt', '--muted', '--surface'];
const TEXTS = ['--foreground', '--foreground-alt', '--muted-foreground'];

describe.each(Object.entries(THEMES))('the texts of the two apps, %s theme', (_theme, vars) => {
	const colour = (name: string) => parse(vars[name]);

	it.each(TEXTS.flatMap((text) => GROUNDS.map((ground) => [text, ground])))('%s on %s', (text, ground) => {
		expect(contrast(colour(text), colour(ground))).toBeGreaterThanOrEqual(4.5);
	});

	it('--accent-foreground on --accent, a tab under the pointer', () => {
		expect(contrast(colour('--accent-foreground'), colour('--accent'))).toBeGreaterThanOrEqual(4.5);
	});

	// The colour of the examples is one of the texts above, whatever the colour of the field.
	it('writes the example in an empty field in a grey that is read', () => {
		expect(CSS).toMatch(/\.back-office ::placeholder\s*\{\s*color:\s*var\(--muted-foreground\);/);
	});
});

describe('the public site', () => {
	it('has a grey of its own for small texts, which reads on white; the two apps set theirs', () => {
		const grey = declared(':root')['--muted-foreground'];
		expect(grey).toBe('hsl(0 0% 46%)');
		expect(contrast(parse(grey), parse(declared(':root')['--background']))).toBeGreaterThanOrEqual(4.5);
		expect(CSS.match(/[^{}\n]*::placeholder[^{}]*\{/g)!.map((s) => s.trim())).toEqual([
			'.back-office ::placeholder {'
		]);
	});

	// The first script of app.html, run as the browser does, the dark theme chosen.
	const script = [...read('src/app.html').matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
		.map(([, body]) => body)
		.find((body) => body.includes('admin-dark-mode'))!;

	function classesAt(pathname: string): string[] {
		const classes: string[] = [];
		const document = {
			documentElement: { classList: { add: (c: string) => classes.push(c) }, style: { setProperty() {} } }
		};
		new Function('document', 'location', 'localStorage', 'sessionStorage', 'navigator', 'matchMedia', script)(
			document,
			{ pathname },
			{ getItem: () => 'true' },
			{ getItem: () => null },
			{ userAgent: '' },
			() => ({ matches: false })
		);
		return classes;
	}

	it.each(['/admin', '/admin/events/1', '/staff', '/staff/taches', '/login', '/forgot-password', '/staff/reset-password/x'])(
		'%s opens in the dark theme that was chosen',
		(path) => expect(classesAt(path)).toContain('dark')
	);

	it.each(['/', '/events', '/tickets/abc', '/carte-cadeau/imprimer/1', '/administration', '/staffing'])(
		'%s never does',
		(path) => expect(classesAt(path)).not.toContain('dark')
	);
});

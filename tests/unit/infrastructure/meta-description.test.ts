// @vitest-environment node
//
// Search engines show a page's description under its title. app.html used to
// carry a generic one, sent first on every page, ahead of the page's own.
// The pages the sitemap always or often lists each say their own, once.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const descriptions = (path: string) =>
	readFileSync(join(repoRoot, path), 'utf8').match(/<meta\s+name="description"/g)?.length ?? 0;

describe('meta description', () => {
	it('is not in app.html, where it would double every page’s own', () => {
		expect(descriptions('src/app.html')).toBe(0);
	});

	it.each(['', 'events/', 'a-venir/', 'talents/', 'manifesto/', 'contact/'])(
		'is given once by /%s',
		(route) => {
			expect(descriptions(`src/routes/(public)/${route}+page.svelte`)).toBe(1);
		}
	);
});

/**
 * The production build (`pnpm build`), for the tests of what a phone keeps of it. Without one,
 * or with one older than what it is made from, there is nothing to read: these tests are left
 * out, but for CI, which builds before it tests.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';

export const CLIENT = '.svelte-kit/output/client';

const SOURCES = [
	'vite.config.ts',
	'scripts/door-page.ts',
	'static/offline.html',
	...['src/lib/staff/door', 'src/lib/staff/offline', 'src/lib/components/staff/scanner'].flatMap((folder) =>
		readdirSync(folder).map((file) => `${folder}/${file}`)
	)
];

const builtAt = existsSync(`${CLIENT}/sw.js`) ? statSync(`${CLIENT}/sw.js`).mtimeMs : 0;

export const noBuild = !process.env.CI && SOURCES.some((file) => statSync(file).mtimeMs > builtAt);

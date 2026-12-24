// @vitest-environment node
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { startupImageLinks, startupImages } from '../../../src/lib/server/startup-images';

const SPLASH = join(process.cwd(), 'static/splash');

describe('startup images of the installed apps', () => {
	it('has, for each app, one image per screen and orientation, each with its own media query', () => {
		for (const app of ['admin', 'staff'] as const) {
			const images = startupImages(app);
			expect(images.length).toBeGreaterThan(20);
			expect(new Set(images.map((i) => i.media)).size).toBe(images.length);
			expect(images.every((i) => i.href.startsWith(`/splash/${app}-`))).toBe(true);
		}
	});

	it('names the iPhone 15 screen exactly: iOS ignores an image of another size', () => {
		expect(startupImages('staff')).toContainEqual({
			href: '/splash/staff-1179x2556.png',
			media: 'screen and (device-width: 393px) and (device-height: 852px) and (-webkit-device-pixel-ratio: 3) and (orientation: portrait)'
		});
	});

	it('gives an iPad its landscape image, the same screen turned', () => {
		expect(startupImages('admin')).toContainEqual({
			href: '/splash/admin-2360x1640.png',
			media: 'screen and (device-width: 820px) and (device-height: 1180px) and (-webkit-device-pixel-ratio: 2) and (orientation: landscape)'
		});
	});

	it('links only images that exist, and every image is linked (run startup-images.mjs after a change)', () => {
		const linked = [...startupImages('admin'), ...startupImages('staff')].map((i) => i.href);
		for (const href of linked) expect(existsSync(join(SPLASH, '..', href)), href).toBe(true);
		expect(readdirSync(SPLASH).sort()).toEqual(linked.map((h) => h.replace('/splash/', '')).sort());
	});

	it('writes them as link elements for the page head', () => {
		const links = startupImageLinks('admin');
		expect(links.match(/<link rel="apple-touch-startup-image" /g)).toHaveLength(startupImages('admin').length);
		expect(links).toContain('href="/splash/admin-1179x2556.png"');
	});
});

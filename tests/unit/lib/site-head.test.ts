// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isHttpError } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { siteIcons, siteOf, withSiteHead, type Site } from '../../../src/lib/server/site-head';
import { GET } from '../../../src/routes/manifest.webmanifest/+server';

const APP_HTML = readFileSync(join(process.cwd(), 'src/app.html'), 'utf8');

const HOSTS: { host: string; site: Site; dir: string }[] = [
	{ host: 'germinalstudio.co', site: 'public', dir: '/' },
	{ host: 'admin.germinalstudio.co', site: 'admin', dir: '/' },
	{ host: 'staff.germinalstudio.co', site: 'staff', dir: '/' },
	{ host: 'staging.germinalstudio.co', site: 'public', dir: '/staging/' },
	{ host: 'admin-staging.germinalstudio.co', site: 'admin', dir: '/staging/' },
	{ host: 'staff-staging.germinalstudio.co', site: 'staff', dir: '/staging/' }
];
const APPS = HOSTS.filter((h) => h.site !== 'public');
const WEBSITES = HOSTS.filter((h) => h.site === 'public');

async function manifest(host: string) {
	return GET({ url: new URL(`https://${host}/manifest.webmanifest`) } as Parameters<typeof GET>[0]);
}

describe('siteOf', () => {
	it.each(HOSTS)('knows $host by its domain, whatever the route', ({ host, site }) => {
		expect(siteOf(host, null)).toBe(site);
		expect(siteOf(host, '/(public)')).toBe(site);
	});

	it.each(['localhost', 'germinal.henga.dev'])('goes by the route on %s, which serves all three', (host) => {
		expect(siteOf(host, '/(public)/events/[slug]')).toBe('public');
		expect(siteOf(host, '/(admin)/admin')).toBe('admin');
		expect(siteOf(host, '/(auth)/login')).toBe('admin');
		expect(siteOf(host, '/(staff)/staff')).toBe('staff');
		expect(siteOf(host, '/(auth)/staff/reset-password/[token]')).toBe('staff');
		expect(siteOf(host, null)).toBe('public');
	});
});

describe('siteIcons', () => {
	it.each(HOSTS)('gives $host icons of its environment, all of them there', ({ host, site, dir }) => {
		for (const src of Object.values(siteIcons(site, host))) {
			expect(src.slice(0, src.lastIndexOf('/') + 1)).toBe(dir);
			expect(existsSync(join(process.cwd(), 'static', src)), src).toBe(true);
		}
	});

	it.each(['/', '/staging/'])('leaves the plain G to the public site and Staff, and marks the tab of Admin, in %s', (dir) => {
		const favicon = (site: Site) => siteIcons(site, HOSTS.find((h) => h.site === site && h.dir === dir)!.host).favicon;
		expect(favicon('staff')).toBe(favicon('public'));
		expect(favicon('admin')).not.toBe(favicon('public'));
	});

	it('tells staging from production in every tab', () => {
		expect(new Set(HOSTS.map(({ host, site }) => siteIcons(site, host).favicon)).size).toBe(4);
	});

	it('gives no two apps the same Home Screen icon', () => {
		expect(new Set(APPS.map(({ host, site }) => siteIcons(site, host).icon512)).size).toBe(APPS.length);
	});

	it('names Admin on its icon and leaves the plain logo to Staff', () => {
		expect(siteIcons('admin', 'admin.germinalstudio.co').icon192).toBe('/pwa-admin-192x192.png');
		expect(siteIcons('staff', 'staff.germinalstudio.co').icon192).toBe('/pwa-192x192.png');
	});
});

describe('the head of app.html', () => {
	it.each(APPS)('makes $host installable, with its icons', ({ host, site }) => {
		const head = withSiteHead(APP_HTML, site, host);
		const { favicon, icon192 } = siteIcons(site, host);
		expect(head).toContain(`<link rel="icon" href="${favicon}" />`);
		expect(head).toContain(`<link rel="apple-touch-icon" href="${icon192}" />`);
		expect(head).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
		expect(head).toContain('<meta name="apple-mobile-web-app-capable" content="yes" />');
		expect(head).toContain('<meta name="theme-color" content="#171717" />');
		expect(head).toContain(`content="Germinal ${site === 'admin' ? 'Admin' : 'Staff'}"`);
		expect(head).toContain(`href="/splash/${site}-1179x2556.png"`);
	});

	it.each(WEBSITES)('offers nothing to install on $host', ({ host, site }) => {
		const head = withSiteHead(APP_HTML, site, host);
		const { favicon, icon192 } = siteIcons(site, host);
		expect(head).toContain(`<link rel="icon" href="${favicon}" />`);
		expect(head).toContain(`<link rel="apple-touch-icon" href="${icon192}" />`);
		expect(head).toContain('<meta name="theme-color" content="#ffffff" />');
		expect(head).not.toMatch(/rel="manifest"|web-app-capable|startup-image/);
	});
});

describe('GET /manifest.webmanifest', () => {
	it.each(APPS)('lists the icons of $host', async ({ host, site }) => {
		const body = await (await manifest(host)).json();
		const { icon192, icon512 } = siteIcons(site, host);
		expect(body.short_name).toBe(site === 'admin' ? 'Admin' : 'Staff');
		expect(body.icons.map((i: { src: string }) => i.src)).toEqual([icon192, icon512, icon512]);
	});

	it.each(WEBSITES)('is not there on $host', async ({ host }) => {
		const thrown = await manifest(host).catch((e) => e);
		expect(isHttpError(thrown) && thrown.status).toBe(404);
	});
});

/**
 * What tells the three sites (public, Admin, Staff) apart outside their
 * pages: the icon of the tab and of the Home Screen, and whether a browser
 * may install the site as an app. Admin and Staff are apps; the public site
 * is a website and offers nothing to install.
 *
 * The icons come from docs/brand/logo/ (see its README). Staging has its own
 * set, the same drawings in ink on amber, under /staging/.
 */
import { isAdminDomain, isStaffDomain, isStagingHost } from './hostname.ts';
import { startupImageLinks } from './startup-images.ts';

export type Site = 'public' | 'admin' | 'staff';
export type InstalledApp = Exclude<Site, 'public'>;

/**
 * The site a request is for. The domain says it, except on a host that
 * serves all three (localhost, the demo): there the route does.
 */
export function siteOf(hostname: string, routeId: string | null): Site {
	const admin = isAdminDomain(hostname);
	const staff = isStaffDomain(hostname);
	if (admin && staff) {
		if (routeId?.startsWith('/(staff)') || routeId?.startsWith('/(auth)/staff')) return 'staff';
		return routeId?.startsWith('/(admin)') || routeId?.startsWith('/(auth)') ? 'admin' : 'public';
	}
	return admin ? 'admin' : staff ? 'staff' : 'public';
}

export interface SiteIcons {
	/** Tabs and bookmarks: the G, underlined on Admin. */
	favicon: string;
	/** The Home Screen icon, 192 px. */
	icon192: string;
	/** The same at 512 px, its drawing inside Android's safe circle. */
	icon512: string;
}

const FAVICONS: Record<Site, string> = {
	public: 'favicon.ico',
	admin: 'favicon-admin.ico',
	staff: 'favicon.ico'
};

/** The icons of a site, in the colours of the environment `hostname` belongs to. */
export function siteIcons(site: Site, hostname: string): SiteIcons {
	const dir = isStagingHost(hostname) ? '/staging/' : '/';
	// Staff, the app most people have, wears the logo as the public site does,
	// in its tab too; Admin adds its name to it, or a line where it can't be read.
	const icon = site === 'admin' ? 'pwa-admin' : 'pwa';
	return {
		favicon: dir + FAVICONS[site],
		icon192: `${dir}${icon}-192x192.png`,
		icon512: `${dir}${icon}-512x512.png`
	};
}

/**
 * The head links and metas that make a page installable. Startup images: the
 * installed app opens on a picture of its launch screen on iPhone and iPad.
 */
function installHead(app: InstalledApp): string {
	return [
		'<link rel="manifest" href="/manifest.webmanifest" />',
		'<meta name="apple-mobile-web-app-capable" content="yes" />',
		'<meta name="apple-mobile-web-app-status-bar-style" content="default" />',
		startupImageLinks(app)
	].join('\n\t\t');
}

// The same on every page of an app: built once.
const INSTALL_HEAD: Record<InstalledApp, string> = {
	admin: installHead('admin'),
	staff: installHead('staff')
};

const TITLES: Record<Site, string> = {
	public: 'Germinal',
	admin: 'Germinal Admin',
	staff: 'Germinal Staff'
};

/**
 * Turns the head of app.html, written for the public site in production, into
 * the one of the site and environment being served.
 */
export function withSiteHead(html: string, site: Site, hostname: string): string {
	const { favicon, icon192 } = siteIcons(site, hostname);
	const app = site === 'public' ? null : site;
	return (
		html
			.replace('<link rel="icon" href="/favicon.ico" />', `<link rel="icon" href="${favicon}" />`)
			.replace(
				'<link rel="apple-touch-icon" href="/pwa-192x192.png" />',
				`<link rel="apple-touch-icon" href="${icon192}" />${app ? '\n\t\t' + INSTALL_HEAD[app] : ''}`
			)
			// Ink, like the launch screen: the status bar and the screen an
			// installed app opens on are one colour.
			.replace(
				'<meta name="theme-color" content="#ffffff" />',
				`<meta name="theme-color" content="${app ? '#171717' : '#ffffff'}" />`
			)
			.replace(
				'<meta name="apple-mobile-web-app-title" content="Germinal" />',
				`<meta name="apple-mobile-web-app-title" content="${TITLES[site]}" />`
			)
	);
}

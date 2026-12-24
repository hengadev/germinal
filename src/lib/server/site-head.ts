/**
 * What tells the three sites (public, Admin, Staff) apart outside their
 * pages: the icon of the tab and of the Home Screen, the colour and the name.
 *
 * The icons come from docs/brand/logo/ (see its README). Staging has its own
 * set, the same drawings in ink on amber, under /staging/.
 */
import { isAdminDomain, isStaffDomain, isStagingHost } from './hostname.ts';
import { startupImageLinks } from './startup-images.ts';

export type Site = 'public' | 'admin' | 'staff';

/**
 * The site a request is for. The domain says it, except on a host that
 * serves all three (localhost, the demo): there the route does.
 */
export function siteOf(hostname: string, routeId: string | null): Site {
	const admin = isAdminDomain(hostname);
	const staff = isStaffDomain(hostname);
	if (admin && staff) {
		if (routeId?.startsWith('/(staff)')) return 'staff';
		return routeId?.startsWith('/(admin)') || routeId?.startsWith('/(auth)') ? 'admin' : 'public';
	}
	return admin ? 'admin' : staff ? 'staff' : 'public';
}

export interface SiteIcons {
	/** Tabs and bookmarks: one capital, G, A or S. */
	favicon: string;
	/** The Home Screen icon, 192 px. */
	icon192: string;
	/** The same at 512 px, its drawing inside Android's safe circle. */
	icon512: string;
}

const FAVICONS: Record<Site, string> = {
	public: 'favicon.ico',
	admin: 'favicon-admin.ico',
	staff: 'favicon-staff.ico'
};

/** The icons of a site, in the colours of the environment `hostname` belongs to. */
export function siteIcons(site: Site, hostname: string): SiteIcons {
	const dir = isStagingHost(hostname) ? '/staging/' : '/';
	// Staff, the app most people have, wears the logo as the public site does;
	// Admin adds its name to it.
	const icon = site === 'admin' ? 'pwa-admin' : 'pwa';
	return {
		favicon: dir + FAVICONS[site],
		icon192: `${dir}${icon}-192x192.png`,
		icon512: `${dir}${icon}-512x512.png`
	};
}

// The installed Admin and Staff apps open on a picture of their launch screen
// on iPhone and iPad. The same links on every page of an app: built once.
const STARTUP_IMAGES: Record<Exclude<Site, 'public'>, string> = {
	admin: startupImageLinks('admin'),
	staff: startupImageLinks('staff')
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
				`<link rel="apple-touch-icon" href="${icon192}" />${app ? '\n\t\t' + STARTUP_IMAGES[app] : ''}`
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

import { error, type RequestHandler } from '@sveltejs/kit';
import { isAdminDomain, isStaffDomain } from '#lib/server/hostname.ts';
import { siteIcons, type InstalledApp } from '#lib/server/site-head.ts';

// The ground of the Admin and Staff apps' splash and launch screens: one
// colour from the tap on the icon to the app.
const INK = '#171717';

const APPS: Record<InstalledApp, { name: string; short_name: string; description: string; lang: string }> = {
	admin: {
		name: 'Germinal Admin',
		short_name: 'Admin',
		description: 'Germinal admin dashboard for event and reservation management',
		lang: 'en'
	},
	staff: {
		name: 'Germinal Staff',
		short_name: 'Staff',
		description: 'Portail du personnel Germinal pour la gestion des événements et des réservations',
		lang: 'fr'
	}
};

/** The Admin and Staff apps are installed from their own domains; the public site is not an app. */
export const GET: RequestHandler = async ({ url }) => {
	const app = isAdminDomain(url.hostname) ? 'admin' : isStaffDomain(url.hostname) ? 'staff' : null;
	if (!app) error(404, 'Not Found');

	const { icon192, icon512 } = siteIcons(app, url.hostname);
	return Response.json({
		...APPS[app],
		start_url: '/',
		display: 'standalone',
		background_color: INK,
		theme_color: INK,
		scope: '/',
		icons: [
			{ src: icon192, sizes: '192x192', type: 'image/png' },
			{ src: icon512, sizes: '512x512', type: 'image/png' },
			{ src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
		]
	});
};

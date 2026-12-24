import { type RequestHandler } from '@sveltejs/kit';
import { isAdminDomain, isStaffDomain } from '#lib/server/hostname.ts';
import { siteIcons, type Site } from '#lib/server/site-head.ts';

// The ground of the Admin and Staff apps' splash and launch screens: one
// colour from the tap on the icon to the app.
const INK = '#171717';

const APPS: Record<Site, { name: string; short_name: string; description: string; lang: string }> = {
	public: {
		name: 'Germinal Event Ticketing',
		short_name: 'Germinal',
		description: 'Event ticketing and reservation management platform',
		lang: 'en'
	},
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

export const GET: RequestHandler = async ({ url }) => {
	const app = isAdminDomain(url.hostname) ? 'admin' : isStaffDomain(url.hostname) ? 'staff' : 'public';
	const ground = app === 'public' ? '#ffffff' : INK;

	const { icon192, icon512 } = siteIcons(app, url.hostname);
	return Response.json({
		...APPS[app],
		start_url: '/',
		display: 'standalone',
		background_color: ground,
		theme_color: ground,
		scope: '/',
		icons: [
			{ src: icon192, sizes: '192x192', type: 'image/png' },
			{ src: icon512, sizes: '512x512', type: 'image/png' },
			{ src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
		]
	});
};

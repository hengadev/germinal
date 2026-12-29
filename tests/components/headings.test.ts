/** The headings of the admin pages, which a screen reader lists: blocks under the title, their parts under them. */
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TalentCategoriesTab from '../../src/lib/components/admin/TalentCategoriesTab.svelte';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import Bookings from '../../src/routes/(admin)/admin/reservations/+page.svelte';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import WithToasts from './WithToasts.svelte';

/** The headings of a part of a page, « 2 Jours » for one, windows aside: a window has its own title. */
const outline = (root: Element | Document = document) =>
	[...root.querySelectorAll('h1, h2, h3, h4, h5, h6')]
		.filter((heading) => !heading.closest('[role="dialog"]'))
		.map((heading) => `${heading.tagName[1]} ${heading.textContent!.replace(/\s+/g, ' ').trim()}`);

/** Those that are more than one level under what comes before them, itself under a heading of level `under`. */
function skipped(headings: string[], under = 1) {
	let level = under;
	return headings.filter((heading) => {
		const before = level;
		level = Number(heading[0]);
		return level > before + 1;
	});
}

beforeEach(() => {
	vi.stubGlobal('fetch', async (url: string) =>
		Response.json(url === '/api/admin/events/e1/tasks' ? { tasks: [{ id: 't1', title: 'Dresser les tables', status: 'pending', priority: 'high' }] } : [])
	);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('the editor of an Event', () => {
	const services = [{ serviceId: 's1', date: '2020-12-27', kind: 'dinner' }];
	const data = {
		event: { id: 'e1', titleFr: 'Table d’hiver', visibility: 'public', timeZone: 'Europe/Paris', media: [] },
		days: [{ date: '2020-12-27', kinds: ['dinner'] }],
		schedule: services.map((service) => ({ ...service, defaultDurationMinutes: 120, seatings: [] })),
		pricing: {
			menus: [],
			services: services.map((service) => ({ ...service, menuId: null, drinkCardId: null, priceAmount: 7200, seatingCount: 0, legacySeatings: [] })),
			currency: 'EUR',
		},
		reservations: [],
		promoCodes: [],
		hasReservations: false,
	};

	it('has one title, blocks under it in every tab, and no level skipped', async () => {
		render(WithToasts, { component: EventPage, data, form: null });
		await waitFor(() => expect(outline()).toContain('3 Dresser les tables'));
		expect(outline().filter((heading) => heading.startsWith('1'))).toEqual(['1 Table d’hiver']);

		const panels = [...document.querySelectorAll('[role="tabpanel"]')];
		expect(panels.length).toBeGreaterThan(10);
		for (const panel of panels) expect(skipped(outline(panel)), panel.id).toEqual([]);
		expect(outline()).toEqual(expect.arrayContaining(['2 Jours', '3 Exceptions', '2 Programme type', '2 Tâches de l\'événement', '2 Équipe de l\'événement']));
	});
});

describe('elsewhere', () => {
	it('the staff roles', async () => {
		const archived = { id: 'bar', name: 'Bar', permissions: [], archivedAt: '2026-12-01T10:00:00Z', assignmentCount: 0 };
		render(WithToasts, { component: RolesTab, roles: [archived] });
		await fireEvent.click(screen.getByRole('button', { name: 'Nouveau rôle' }));
		expect(outline()[0]).toBe('2 Rôles du staff');
		expect(outline()).toHaveLength(3);
		expect(skipped(outline())).toEqual([]);
	});

	it('the categories of the talents', () => {
		const category = { id: 'c1', name: 'danse', displayNameEn: 'Dance', displayNameFr: 'Danse', slug: 'danse', sortOrder: 0, published: true };
		render(WithToasts, { component: TalentCategoriesTab, categories: [category], isMobile: true });
		expect(outline()).toEqual(['2 Danse']);
	});

	it('the list of Reservations, empty', () => {
		render(Bookings, { data: { reservations: [], total: 0, found: 0, page: 1, pageCount: 1, balance: null, seatings: { upcoming: [], past: [] }, filters: { search: '', status: '', seating: '', sort: '' } } } as never);
		expect(outline()).toEqual(['1 Réservations', '2 Aucune réservation trouvée']);
	});
});

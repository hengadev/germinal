/**
 * The menus of the staff app: one place and one name for each action. The ⋮ beside the title
 * of an Event holds what is done to the Event, the ⋮ of the header what is done to the app.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { createRawSnippet, flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventActionsMenu from '../../src/lib/components/staff/event-menu/EventActionsMenu.svelte';
import { eventMenuEntries } from '../../src/lib/components/staff/event-menu/event-menu-entries.ts';
import { closeInviteForm, inviteForm } from '../../src/lib/components/staff/event-menu/invite-form.svelte.ts';
import HeaderActions from '../../src/lib/components/staff/nav/HeaderActions.svelte';
import { effectivePermissions } from '../../src/lib/staff/access.ts';
import { STARTING_STAFF_ROLES, type StaffPermission } from '../../src/lib/staff/permissions.ts';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import { newPhone } from '../fixtures/phone-storage.ts';
import { goto, preloadData } from './app-navigation.ts';
import { page } from './app-state.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => {} }));

const EVENT_PAGE = '/(staff)/staff/events/[id]';
const underWay = [{ eventId: 'e1', title: 'Table d’hiver' }];

const role = (name: string) =>
	name === 'Admin'
		? effectivePermissions({ kind: 'admin' })
		: effectivePermissions({ kind: 'assignment', rolePermissions: STARTING_STAFF_ROLES.find((r) => r.name === name)!.permissions });

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	newPhone();
});
afterEach(() => {
	cleanup();
	closeInviteForm();
	goto.mockReset();
	Object.assign(page, { url: new URL('http://localhost/'), params: {}, data: {} });
	page.route.id = null;
	vi.unstubAllGlobals();
});

/** The page of the Event that is open, for someone who holds these permissions. */
function onEvent(held: readonly StaffPermission[], { day = '2099-01-22' as string | null } = {}) {
	const can = (permission: StaffPermission) => held.includes(permission);
	page.route.id = EVENT_PAGE;
	page.params = { id: 'e1' };
	page.data = {
		access: { day, canWalkIn: can('walk_in'), canComp: can('comp'), canCloseBookings: can('close_bookings') },
		arrivees: day ? {} : null,
	};
}

/** The Events the header's shortcuts can act on, as the server says it: one Event, under way. */
const targetsFor = (held: readonly StaffPermission[]) => ({
	invite: held.includes('invite') ? underWay : [],
	closeBookings: held.includes('close_bookings') ? underWay : [],
	walkIn: held.includes('walk_in') ? underWay : [],
});

/** Opens a ⋮, says what is in it, in order, and closes it. None when the ⋮ is not there. */
async function entries(name: 'Menu' | 'Plus d\'actions') {
	const trigger = screen.queryByRole('button', { name });
	if (!trigger) return null;
	await fireEvent.keyDown(trigger, { key: 'Enter' });
	const menu = await screen.findByRole('menu');
	const found = [...menu.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent!.trim());
	await fireEvent.keyDown(menu, { key: 'Escape' });
	await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
	return found;
}

async function menus(held: readonly StaffPermission[], { signsOut = true } = {}) {
	render(WithToasts, { component: HeaderActions as never, targets: targetsFor(held), signsOut });
	if (page.route.id === EVENT_PAGE) render(EventActionsMenu, eventMenuEntries(page.data as never));
	return { title: await entries('Plus d\'actions'), header: await entries('Menu') };
}

const APP = ['Actualiser', 'Mode sombre', 'Se déconnecter'];

describe.each([
	['Admin', ['Ajouter un walk-in', 'Invité déjà sur place (offert)', 'Fermer aux réservations'], ['Fermer aux réservations', 'Ajouter un walk-in']],
	['Responsable', ['Ajouter un walk-in'], ['Ajouter un walk-in']],
	['Porte', ['Ajouter un walk-in'], ['Ajouter un walk-in']],
	['Salle', null, []],
	['Cuisine', null, []],
	['Bar', null, []],
])('for %s', (name, ofEvent, shortcuts) => {
	it('on the page of an Event under way, shows each action in one of the two ⋮', async () => {
		onEvent(role(name));
		expect(await menus(role(name))).toEqual({ title: ofEvent, header: APP });
	});

	it('on the other pages, the header still offers what was its own', async () => {
		expect(await menus(role(name))).toEqual({ title: null, header: [...shortcuts, ...APP] });
	});
});

describe('the menus', () => {
	it('keep the walk-in in the header on the page of an Event that is over, while another is under way', async () => {
		onEvent(role('Porte'), { day: null });
		expect(await menus(role('Porte'))).toEqual({ title: null, header: ['Ajouter un walk-in', ...APP] });
	});

	it('leave signing out to the menu on the left, on a computer', async () => {
		onEvent(role('Porte'));
		expect((await menus(role('Porte'), { signsOut: false })).header).toEqual(['Actualiser', 'Mode sombre']);
	});
});

/** The layout, with its two menus: the header and the bar of a phone, the sidebar of a computer. */
function drawLayout(path: string, targets = targetsFor(role('Admin'))) {
	page.url = new URL(path, 'http://localhost/');
	render(StaffLayout, {
		data: { user: { email: 'camille@example.com', role: 'staff' }, scanTargets: underWay, doorDays: [], headerActions: targets } as never,
		children: createRawSnippet(() => ({ render: () => '<p>La liste des invités</p>' })),
	});
	const [header, sidebar] = [screen.getByRole('banner'), screen.getByRole('complementary')];
	const bar = screen.getAllByRole('navigation').find((nav) => !sidebar.contains(nav))!;
	return { header: within(header), bar, sidebar: within(sidebar) };
}
/** The links of a menu, and which one is marked as open. */
const links = (nav: HTMLElement) =>
	within(nav)
		.getAllByRole('link')
		.map((link) => `${link.textContent!.trim()}${link.getAttribute('aria-current') === 'page' ? ' *' : ''}`);

describe.each([
	['/staff', ['Événements *', 'Tâches', 'Compte']],
	['/staff/events/e1', ['Événements *', 'Tâches', 'Compte']],
	['/staff/taches', ['Événements', 'Tâches *', 'Compte']],
	['/staff/change-password', ['Événements', 'Tâches', 'Compte *']],
])('on %s', (path, expected) => {
	it('the menu on the left and the bar of a phone read the same, and mark the page that is open', () => {
		const { bar, sidebar } = drawLayout(path);
		expect(links(bar)).toEqual(expected);
		expect(links(sidebar.getByRole('navigation'))).toEqual(expected);
		expect(sidebar.getByRole('button', { name: 'Se déconnecter' })).toBeVisible();
	});
});

describe('« Nouvelle invitation (offerte) », opened from another page', () => {
	it('leaves the keyboard on the « + », which the sheet gives it back to', async () => {
		preloadData.mockResolvedValue({ type: 'loaded' });
		// SvelteKit leaves the focus on nothing once another page is open.
		goto.mockImplementation(async () => (document.activeElement as HTMLElement).blur());
		const { header } = drawLayout('/staff/taches');
		const plus = header.getByRole('button', { name: 'Nouvelle invitation (offerte)' });
		plus.focus();
		await fireEvent.click(plus);
		await waitFor(() => expect(inviteForm.open).toBe(true));
		flushSync();
		expect(plus).toHaveFocus();
	});
});

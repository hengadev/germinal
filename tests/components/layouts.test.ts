/**
 * The layouts of Admin and Staff. The page is the same element at every width: only what is
 * around it changes, and what scrolls.
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../src/routes/(admin)/+layout.svelte';
import Dashboard from '../../src/routes/(admin)/admin/+page.svelte';
import AuthLayout from '../../src/routes/(auth)/+layout.svelte';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import { newPhone } from '../fixtures/phone-storage.ts';
import { settle } from './app-navigating.svelte.ts';
import { arriveAt, changePage, goto, leaveFor, preloadData } from './app-navigation.ts';
import { page } from './app-state.ts';
import InLayout from './InLayout.svelte';
import { pressTab } from './tab-key.ts';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => {} }));

const ADMIN = {
	user: { id: 'a1', email: 'livio@example.com', role: 'admin', createdAt: new Date() },
	staffPortalUrl: 'https://staff.example.com',
	moneyAlertsTotal: 0,
	newDemandesCount: 0,
};
const STAFF = {
	user: { id: 's1', email: 'camille@example.com', role: 'staff', firstName: 'Camille' },
	scanTargets: [] as { eventId: string; title: string }[],
	doorDays: [],
	headerActions: { invite: [], closeBookings: [], walkIn: [] },
};
const underWay = [{ eventId: 'e1', title: 'Table d’hiver' }];

/** The window, which starts narrower or wider than 1024 px, and can cross it. */
let wide = false;
const told = new Set<() => void>();
async function resize(toWide: boolean) {
	wide = toWide;
	told.forEach((tell) => tell());
	await tick();
	await tick();
}

beforeEach(() => {
	wide = false;
	told.clear();
	vi.stubGlobal('matchMedia', (query: string) => ({
		get matches() {
			return query === '(min-width: 64rem)' ? wide : true;
		},
		addEventListener: (_: string, tell: () => void) => told.add(tell),
		removeEventListener: (_: string, tell: () => void) => told.delete(tell),
	}));
	vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	newPhone();
});
afterEach(() => {
	history.replaceState(null, '', '/');
	page.url = new URL('http://localhost/');
	page.data = {};
	vi.unstubAllGlobals();
});

/** The area of the toasts for what was done: the Staff app has other lines that say something,
 * and shows its errors in another corner. */
const done = () => document.querySelector('[role="status"][aria-atomic="false"]') as HTMLElement;

describe.each([
	['admin', AdminLayout, ADMIN],
	['staff', StaffLayout, STAFF],
] as const)('the layout of the %s', (app, layout, data) => {
	const draw = (changes: object = {}) => {
		const ondrawn = vi.fn();
		render(InLayout, { layout: layout as never, data: { ...data, ...changes }, ondrawn });
		return ondrawn;
	};
	const main = () => screen.getByRole('main');

	it('draws the page once, in one main area', () => {
		const drawn = draw();
		expect(drawn).toHaveBeenCalledOnce();
		expect(within(main()).getByRole('heading', { level: 1, name: 'La page' })).toBeInTheDocument();
		expect(screen.getAllByLabelText('Nom')).toHaveLength(1);
	});

	it('begins the header of a phone and the menu of a computer with the logo, then the app', () => {
		draw();
		for (const place of [screen.getByRole('banner'), screen.getByRole('complementary', { name: 'Menu principal' })]) {
			const logo = within(place).getByRole('img', { name: 'Germinal' });
			expect(logo.parentElement).toHaveTextContent(new RegExp(`^${app}$`, 'i'));
			// Nothing is written before it.
			expect(place.textContent!.trim().toLowerCase().startsWith(app)).toBe(true);
		}
		expect(screen.queryByText(/Portail Staff|Panneau d/)).toBeNull();
	});

	it('leaves the main heading to the page', () => {
		draw();
		expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
	});

	it('names its menus in French, beside the page and under it', () => {
		draw();
		const menus = screen.getAllByRole('navigation');
		expect(menus).toHaveLength(2);
		for (const menu of menus) expect(menu).toHaveAccessibleName('Menu principal');
		expect(screen.getByRole('complementary')).toHaveAccessibleName('Menu principal');
	});

	it('hold in the page what is out of its flow', () => {
		// Else a text for a screen reader, low in a page, makes the document taller than a phone:
		// a finger, or a link to a place of the page, then pushes the header off the screen.
		draw();
		expect(document.querySelector('main')).toHaveClass('relative');
	});

	describe('« Aller au contenu »', () => {
		const link = () => screen.getByRole('link', { name: 'Aller au contenu' });

		it('is the first stop, and leads to the first field of the page', async () => {
			history.replaceState(null, '', '/admin/events/e1#tarifs');
			draw();
			await pressTab();
			expect(link()).toHaveFocus();
			await fireEvent.click(link());
			expect(main()).toHaveFocus();
			// The open tab of an Event is in the address.
			expect(location.hash).toBe('#tarifs');

			await pressTab();
			expect(within(main()).getByLabelText('Nom')).toHaveFocus();
		});

		it('leaves nothing behind: a click in the page never puts the keyboard on all of it', async () => {
			draw();
			expect(main()).not.toHaveAttribute('tabindex');
			await fireEvent.click(link());
			expect(main()).toHaveAttribute('tabindex', '-1');
			await fireEvent.pointerDown(screen.getByRole('heading', { level: 1 }));
			expect(main()).not.toHaveAttribute('tabindex');

			await fireEvent.click(link());
			within(main()).getByLabelText('Nom').focus();
			expect(main()).not.toHaveAttribute('tabindex');
		});
	});

	describe('messages', () => {
		const press = (name: string) => fireEvent.click(within(main()).getByRole('button', { name }));
		it('have their two areas before the first one', () => {
			draw();
			expect(done()).toHaveAttribute('role', 'status');
			expect(done().textContent).toBe('');
			expect(screen.getByRole('alert').textContent).toBe('');
		});

		it('appear once, in the area of their kind', async () => {
			draw();
			const [status, alert] = [done(), screen.getByRole('alert')];
			await press('Enregistrer');
			expect(screen.getAllByText('La page est enregistrée.')).toHaveLength(1);
			expect(status).toHaveTextContent('La page est enregistrée.');
			expect(alert.textContent).toBe('');

			await press('Refuser');
			expect(screen.getAllByText('Le nom est obligatoire.')).toHaveLength(1);
			expect(alert).toHaveTextContent('Le nom est obligatoire.');
			expect(status).not.toHaveTextContent('Le nom est obligatoire.');
			// The same areas as before: new ones would say nothing.
			expect([done(), screen.getByRole('alert')]).toEqual([status, alert]);
		});

		it('stand above the bottom bar of a phone', () => {
			draw();
			const bottom = app === 'admin' ? '5.25rem' : '5rem';
			expect(done().parentElement!.style.getPropertyValue('--toasts-bottom')).toBe(`calc(${bottom} + env(safe-area-inset-bottom))`);
		});
	});

	describe('a page that takes its time', () => {
		const bar = () => screen.queryByRole('progressbar', { name: 'Chargement de la page' });
		const after = async (ms: number) => {
			vi.advanceTimersByTime(ms);
			await tick();
		};
		beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
		afterEach(() => {
			settle();
			vi.useRealTimers();
		});

		it('is said by a bar after 300 ms, until it is there or given up', async () => {
			draw();
			changePage(`/${app}/autre`);
			await tick();
			await after(299);
			expect(bar()).toBeNull();
			await after(1);
			expect(bar()).toBeVisible();
			settle();
			await tick();
			expect(bar()).toBeNull();
		});

		it('is not said when it comes sooner, or when the change of page is cancelled', async () => {
			draw();
			changePage(`/${app}/autre`);
			await tick();
			await after(200);
			settle();
			await tick();
			await after(1000);
			expect(bar()).toBeNull();
		});

		it.each([
			['an address that the page writes', { shallow: true }],
			['a file', { willUnload: true }],
			['a form', { type: 'form' }],
		])('is not said of %s', async (_, how) => {
			draw();
			changePage(`/${app}?onglet=brief`, how);
			await tick();
			await after(1000);
			expect(bar()).toBeNull();
		});
	});

	describe('what scrolls', () => {
		let top = 0;
		const scrollWindow = (to: number) => {
			top = to;
			window.dispatchEvent(new Event('scroll'));
		};
		const scrollMain = (to: number) => {
			main().scrollTop = to;
			main().dispatchEvent(new Event('scroll'));
		};
		beforeEach(() => {
			top = 0;
			vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => top);
			vi.spyOn(window, 'scrollTo').mockImplementation(((to: ScrollToOptions) => (top = to.top!)) as never);
		});
		afterEach(() => vi.restoreAllMocks());

		it('hands its height over when the window crosses 1024 px, both ways', async () => {
			draw();
			scrollMain(480);
			await resize(true);
			expect(window.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 480, behavior: 'instant' });

			scrollWindow(700);
			await resize(false);
			expect(main().scrollTop).toBe(700);
		});

		it('is not misled by what goes back to its top on the way', async () => {
			draw();
			scrollMain(480);
			// The browser has laid the page out again, and has not said yet that the size changed.
			wide = true;
			scrollMain(0);
			await resize(true);
			expect(top).toBe(480);
		});

		it('stays at the top when nothing was scrolled, whatever height it had before', async () => {
			draw();
			scrollMain(480);
			await resize(true);
			scrollWindow(0);
			main().scrollTop = 480;
			await resize(false);
			expect(main().scrollTop).toBe(0);
		});

		it('is back at its top on another page, not for an address that the page writes', () => {
			history.replaceState(null, '', `/${app}`);
			draw();
			main().scrollTop = 300;
			arriveAt(`/${app}?onglet=brief`, { shallow: true });
			expect(main().scrollTop).toBe(300);
			arriveAt(`/${app}/autre`);
			expect(main().scrollTop).toBe(0);
		});
	});
});

describe('a link to a place of a page of the admin', () => {
	it('leaves the page there, and a link to the tab of an Event is at the top', () => {
		history.replaceState(null, '', '/admin/bilan');
		render(InLayout, { layout: AdminLayout as never, data: ADMIN });
		const main = document.querySelector('main')!, place = document.createElement('div');
		place.id = 'maintenance';
		main.append(place);
		// The browser has brought the place in sight.
		main.scrollTop = 300;
		arriveAt('/admin/settings#maintenance');
		expect(main.scrollTop).toBe(300);
		arriveAt('/admin/events/e1#bilan');
		expect(main.scrollTop).toBe(0);
	});
});

describe('the menu of the admin, when the bookings to deal with could not be counted', () => {
	const draw = (moneyAlertsTotal: number | null) => render(InLayout, { layout: AdminLayout as never, data: { ...ADMIN, moneyAlertsTotal } });
	const beside = () => within(screen.getByRole('complementary'));
	const toDealWith = () => beside().getByRole('link', { name: /^À traiter/ });

	it('says that the number is not known, and says nothing else of zero', () => {
		draw(null);
		expect(toDealWith()).toHaveAccessibleName('À traiter nombre inconnu');
		expect(within(toDealWith()).getByText('?')).toBeVisible();
	});

	it('the same in a menu reduced to its icons, and in ☰', async () => {
		draw(null);
		await fireEvent.click(beside().getByRole('button', { name: 'Réduire la barre latérale' }));
		expect(beside().getByTitle('À traiter')).toHaveTextContent('nombre inconnu');
		await fireEvent.click(screen.getByRole('button', { name: /menu/i }));
		expect(within(screen.getByRole('dialog')).getByRole('link', { name: /^À traiter/ })).toHaveAccessibleName('À traiter nombre inconnu');
	});

	it('is said on the first page too, with the way to look for oneself', () => {
		const data = { moneyAlerts: null, recentBookings: [], upcomingSessions: [], stats: { pendingReservationsCount: 0, bookedThisWeek: [], paidOnlineThisWeek: [], ticketsThisWeek: 0, upcomingSessionsCount: 0 } };
		render(Dashboard, { data: data as never });
		expect(screen.getByText('Impossible de vérifier ce qu’il y a à traiter.')).toBeVisible();
		expect(screen.getByRole('link', { name: 'À traiter' })).toHaveAttribute('href', '/admin/a-traiter');
	});

	it('has the number when there is one, and none for zero', () => {
		const { unmount } = draw(3);
		expect(toDealWith()).toHaveTextContent(/3$/);
		unmount();
		draw(0);
		expect(toDealWith()).toHaveTextContent(/^À traiter$/);
	});
});

describe('the Staff layout', () => {
	it('says that a page is on its way while its data is asked for, before the change', async () => {
		vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
		let come!: (page: { type: string }) => void;
		preloadData.mockImplementationOnce(() => new Promise((resolve) => (come = resolve)));
		render(InLayout, { layout: StaffLayout as never, data: STAFF });
		expect(leaveFor('/staff/taches')).toBe(false);
		await tick();
		expect(screen.queryByRole('progressbar')).toBeNull();
		vi.advanceTimersByTime(300);
		await tick();
		expect(screen.getByRole('progressbar', { name: 'Chargement de la page' })).toBeVisible();

		come({ type: 'loaded' });
		await vi.waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
		expect(goto).toHaveBeenCalledWith(new URL('/staff/taches', location.href).href, { replace: false });
		vi.useRealTimers();
	});

	it('puts messages above the scan button when there is one', () => {
		render(InLayout, { layout: StaffLayout as never, data: { ...STAFF, scanTargets: underWay } });
		const stack = done().parentElement!;
		expect(stack.style.getPropertyValue('--toasts-bottom')).toBe('calc(8.5rem + env(safe-area-inset-bottom))');
	});
});

describe('the login page and the pages of a password link', () => {
	it('have one main area', () => {
		render(AuthLayout, { children: createRawSnippet(() => ({ render: () => '<h1>Connexion</h1>' })) });
		expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 })).toBeInTheDocument();
	});
});

describe('the top of a phone, in the admin', () => {
	const draw = () => render(InLayout, { layout: AdminLayout as never, data: ADMIN });
	const top = () => document.querySelector('header')!;

	it('gives its line to the name of an Event, on the page of that Event only', () => {
		page.url = new URL('http://localhost/admin/events');
		const list = draw();
		expect(top()).toHaveClass('lg:hidden');
		expect(top()).not.toHaveClass('hidden');
		list.unmount();

		// « ← », the name of the Event and « Publier » are that line: a phone has no height for both.
		page.url = new URL('http://localhost/admin/events/e1');
		draw();
		expect(top()).toHaveClass('hidden');
		// The bar at the bottom still leads everywhere else.
		expect(within(screen.getAllByRole('navigation', { name: 'Menu principal' }).at(-1)!).getByRole('link', { name: 'Accueil' })).toBeInTheDocument();
	});
});

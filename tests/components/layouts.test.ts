/**
 * The layouts of Admin and Staff. The page is the same element at every width: only what is
 * around it changes, and what scrolls.
 */
import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../src/routes/(admin)/+layout.svelte';
import AuthLayout from '../../src/routes/(auth)/+layout.svelte';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import { newPhone } from '../fixtures/phone-storage.ts';
import { arriveAt } from './app-navigation.ts';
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
		/** The area of the toasts for what was done: the Staff app has other lines that say something. */
		const done = () => screen.getByRole('alert').previousElementSibling as HTMLElement;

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

describe('the Staff layout', () => {
	it('puts messages above the scan button when there is one', () => {
		render(InLayout, { layout: StaffLayout as never, data: { ...STAFF, scanTargets: underWay } });
		const stack = screen.getByRole('alert').parentElement!;
		expect(stack.style.getPropertyValue('--toasts-bottom')).toBe('calc(8.5rem + env(safe-area-inset-bottom))');
	});
});

describe('the login page and the pages of a password link', () => {
	it('have one main area', () => {
		render(AuthLayout, { children: createRawSnippet(() => ({ render: () => '<h1>Connexion</h1>' })) });
		expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 })).toBeInTheDocument();
	});
});

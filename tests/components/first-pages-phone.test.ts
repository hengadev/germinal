/**
 * The first pages on a phone: ☰ says how much waits behind it, and the offer to install the app
 * is a block of the first page, never over a page.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../src/routes/(admin)/+layout.svelte';
import Dashboard from '../../src/routes/(admin)/admin/+page.svelte';
import { ADMIN_MOBILE_BAR } from '../../src/routes/(admin)/admin-nav.ts';
import LoginPage from '../../src/routes/(auth)/login/+page.svelte';
import StaffLayout from '../../src/routes/(staff)/+layout.svelte';
import StaffEvents from '../../src/routes/(staff)/staff/+page.svelte';
import { installOffer } from '../../src/lib/components/install/install-prompt.svelte.ts';
import { newPhone } from '../fixtures/phone-storage.ts';
import { page } from './app-state.ts';
import InLayout from './InLayout.svelte';

vi.mock('#lib/staff/ticket-reader.ts', () => ({ ticketReader: async () => {} }));

const ADMIN = {
	user: { id: 'a1', email: 'livio@example.com', role: 'admin', createdAt: new Date() },
	staffPortalUrl: 'https://staff.example.com',
	moneyAlertsTotal: 0 as number | null,
	newDemandesCount: 0,
};
const STAFF = {
	user: { id: 's1', email: 'camille@example.com', role: 'staff', firstName: 'Camille' },
	scanTargets: [] as { eventId: string; title: string }[],
	doorDays: [],
	headerActions: { invite: [], closeBookings: [], walkIn: [] },
};
const DASHBOARD = {
	moneyAlerts: { total: 6, byKind: { refund_failed: 1 } },
	recentBookings: [],
	upcomingSessions: [],
	stats: { pendingReservationsCount: 0, bookedThisWeek: [], paidOnlineThisWeek: [], ticketsThisWeek: 0, upcomingSessionsCount: 0 },
};
const LOGIN = { isAdminDomain: true, showMockCredentials: false, mockCredentials: [], csrfToken: '', notSaved: false, sessionExpired: false, wait: 0 };

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36';

let installed = false;
function phone(userAgent: string) {
	vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
}

beforeEach(() => {
	installed = false;
	Object.assign(installOffer, { platform: 'other', deferredPrompt: null, showIOSSheet: false });
	vi.stubGlobal('matchMedia', (query: string) => ({
		matches: query === '(display-mode: standalone)' ? installed : false,
		addEventListener() {},
		removeEventListener() {},
	}));
	vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
	Element.prototype.animate = () => ({ cancel() {}, set onfinish(done: () => void) { queueMicrotask(done); } }) as never;
	newPhone();
	localStorage.clear();
	phone('Mozilla/5.0 (X11; Linux x86_64) Firefox/130.0');
});
afterEach(() => {
	cleanup();
	page.url = new URL('http://localhost/');
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const admin = (changes: Partial<typeof ADMIN> = {}, path = '/admin/bilan') => {
	page.url = new URL(path, 'http://localhost/');
	return render(InLayout, { layout: AdminLayout as never, data: { ...ADMIN, ...changes } });
};
const burger = () => within(screen.getByRole('banner')).getByRole('button', { name: /^Menu/ });
/** The number written on ☰, as seen. */
const onBurger = () => burger().querySelector('[aria-hidden="true"] > span')?.firstChild?.textContent?.trim() ?? null;
const offer = () => screen.queryByRole('region', { name: /^Installer l'app/ });
const entry = () => within(screen.getByRole('dialog')).queryByRole('button', { name: 'Installer l’app' });

describe('☰ of the Admin app', () => {
	it('has no number when nothing waits behind it', () => {
		admin();
		expect(burger()).toHaveAccessibleName('Menu');
		expect(burger()).toHaveTextContent(/^$/);
	});

	it('has the number, and says it once', () => {
		// The Demandes have their place in the bar: they are not counted on ☰.
		admin({ moneyAlertsTotal: 6, newDemandesCount: 2 });
		expect(burger()).toHaveAccessibleName('Menu, 6 à traiter');
		expect(burger()).toHaveTextContent(/^6$/);
	});

	it('says that the number is not known', () => {
		admin({ moneyAlertsTotal: null });
		expect(burger()).toHaveAccessibleName('Menu, nombre à traiter inconnu');
		expect(onBurger()).toBe('?');
	});

	it('writes « 99+ » past 99, and gives a screen reader the whole number', () => {
		admin({ moneyAlertsTotal: 120, newDemandesCount: 130 });
		expect(burger()).toHaveAccessibleName('Menu, 120 à traiter');
		expect(onBurger()).toBe('99+');

		const bar = screen.getAllByRole('navigation').find((nav) => nav.tagName === 'NAV' && within(nav).queryByRole('link', { name: /Demandes/ }) && !nav.closest('aside'))!;
		const demandes = within(bar).getByRole('link', { name: /Demandes/ });
		expect(within(demandes).getByText('99+')).toHaveAttribute('aria-hidden', 'true');
		expect(demandes).toHaveAccessibleName(/130 à voir/);
		const beside = within(screen.getByRole('complementary')).getByRole('link', { name: /^À traiter/ });
		expect(within(beside).getByText('99+')).toHaveAttribute('aria-hidden', 'true');
		expect(beside).toHaveAccessibleName('À traiter 120');
	});

	it('adds what waits behind it, and is unknown as soon as one part is', () => {
		const at = ADMIN_MOBILE_BAR.indexOf('/admin/demandes');
		ADMIN_MOBILE_BAR.splice(at, 1);
		try {
			admin({ moneyAlertsTotal: 6, newDemandesCount: 2 });
			expect(burger()).toHaveAccessibleName('Menu, 8 à traiter');
			cleanup();
			admin({ moneyAlertsTotal: null, newDemandesCount: 2 });
			expect(burger()).toHaveAccessibleName('Menu, nombre à traiter inconnu');
		} finally {
			ADMIN_MOBILE_BAR.splice(at, 0, '/admin/demandes');
		}
	});

	it.each(['/admin/a-traiter', '/admin/bilan'])('is lit on %s, which has no place in the bar', (path) => {
		admin({}, path);
		expect(burger()).toHaveAttribute('aria-current', 'true');
		expect(burger()).toHaveClass('bg-foreground');
	});

	it.each(['/admin', '/admin/demandes', '/admin/events/e1'])('is not lit on %s', (path) => {
		admin({}, path);
		expect(burger()).not.toHaveAttribute('aria-current');
		expect(burger()).not.toHaveClass('bg-foreground');
	});
});

describe('the first page of the Admin app', () => {
	it('has the red block right under the title, before the four buttons', () => {
		render(Dashboard, { data: DASHBOARD as never });
		const title = screen.getByRole('heading', { level: 1 }).parentElement!;
		const block = screen.getByRole('link', { name: 'À traiter' });
		expect(title.nextElementSibling).toContainElement(block);
		expect(title.nextElementSibling!.compareDocumentPosition(screen.getByRole('button', { name: 'Nouvel événement' }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});
});

describe('the offer to install the app', () => {
	/** The layout has started the detection; the page is drawn after it, as the first page. */
	const firstPage = async () => {
		admin({}, '/admin');
		const drawn = render(Dashboard, { data: DASHBOARD as never });
		await tick();
		return drawn;
	};

	it('is a block of the first page, after the rest', async () => {
		phone(IPHONE);
		const { container } = await firstPage();
		const block = offer()!;
		expect(block).toHaveAccessibleName("Installer l'app Admin");
		expect(block).not.toHaveClass('fixed');
		expect(block.parentElement).toBe(container.querySelector('.container'));
		expect(block.nextElementSibling).toBeNull();
		expect(within(block).getByRole('button', { name: 'Comment faire' })).toBeInTheDocument();
	});

	it('is nowhere on the login page, its sheet neither', () => {
		phone(IPHONE);
		installOffer.platform = 'ios';
		installOffer.showIOSSheet = true;
		render(LoginPage, { data: LOGIN as never, form: null });
		expect(offer()).toBeNull();
		expect(screen.queryByRole('dialog')).toBeNull();
		expect(screen.queryByText(/Installer|Comment faire|Plus tard/)).toBeNull();
	});

	it('is not on another page, where ☰ has it on an iPhone', async () => {
		phone(IPHONE);
		admin();
		await tick();
		expect(offer()).toBeNull();

		burger().focus();
		await fireEvent.click(burger());
		await fireEvent.click(entry()!);
		const sheet = await screen.findByRole('dialog', { name: "Installer l'app sur l'écran d'accueil" });
		// The drawer is closed, and the keyboard comes back to ☰.
		expect(screen.queryAllByRole('dialog')).toEqual([sheet]);
		await waitFor(() => expect(sheet).toContainElement(document.activeElement as HTMLElement));
		await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
		await waitFor(() => expect(burger()).toHaveFocus());
	});

	it('asks the browser from ☰, on Android', async () => {
		phone(ANDROID);
		const prompt = vi.fn();
		installOffer.deferredPrompt = Object.assign(new Event('beforeinstallprompt'), { prompt, userChoice: Promise.resolve({ outcome: 'accepted' }) });
		admin();
		await fireEvent.click(burger());
		await fireEvent.click(entry()!);
		await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
	});

	it('is nowhere when the phone cannot install the app', async () => {
		await firstPage();
		expect(offer()).toBeNull();
		await fireEvent.click(burger());
		expect(entry()).toBeNull();
	});

	it('is nowhere once the app is installed', async () => {
		phone(IPHONE);
		installed = true;
		await firstPage();
		expect(offer()).toBeNull();
		await fireEvent.click(burger());
		expect(entry()).toBeNull();
	});

	it('is put off for 14 days by « Plus tard », and stays in ☰', async () => {
		phone(IPHONE);
		const { unmount } = await firstPage();
		await fireEvent.click(within(offer()!).getByRole('button', { name: 'Plus tard' }));
		await waitFor(() => expect(offer()).toBeNull());
		await fireEvent.click(burger());
		expect(entry()).not.toBeNull();
		unmount();

		const now = Date.now();
		const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 13 * 86_400_000);
		const again = render(Dashboard, { data: DASHBOARD as never });
		flushSync();
		expect(offer()).toBeNull();
		again.unmount();
		clock.mockReturnValue(now + 15 * 86_400_000);
		render(Dashboard, { data: DASHBOARD as never });
		expect(offer()).not.toBeNull();
	});

	describe('in the Staff app', () => {
		const staff = () => render(InLayout, { layout: StaffLayout as never, data: STAFF });

		it('is in ⋮ on a page that is not the first, on an iPhone', async () => {
			phone(IPHONE);
			staff();
			await tick();
			expect(offer()).toBeNull();
			await fireEvent.keyDown(within(screen.getByRole('banner')).getByRole('button', { name: 'Menu' }), { key: 'Enter' });
			expect(await screen.findByRole('menuitem', { name: "Installer l'app" })).toBeInTheDocument();
		});

		it.each([
			[[], false],
			[[{ eventId: 'e1', title: 'Table d’hiver' }], true],
		])('ends « Mes événements », clear of the button that scans', async (scanTargets, scans) => {
			phone(IPHONE);
			staff();
			const { container } = render(StaffEvents, { data: { ...STAFF, scanTargets, assignments: [] } as never });
			await tick();
			const block = offer()!;
			expect(block).toHaveAccessibleName("Installer l'app Staff");
			expect(block.parentElement).toBe(container.querySelector('.container'));
			expect(block.nextElementSibling).toBeNull();
			expect(block.classList.contains('mb-16')).toBe(scans);
		});
	});
});

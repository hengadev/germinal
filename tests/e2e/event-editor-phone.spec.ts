import { test, expect, type Page } from '@playwright/test';

// The admin of the mock-data mode, as playwright.config.ts gives it to the server
const EMAIL = process.env.MOCK_ADMIN_EMAIL || 'playwright@test.dev';
const PASSWORD = process.env.MOCK_ADMIN_PASSWORD || 'playwright123';

/** What is left of a phone of 390 × 844 when its browser shows its bars. */
const PHONE = { width: 390, height: 664 };

/** How wide the page is, and how much of <main> comes after the last thing it shows. */
const measure = (page: Page) =>
	page.evaluate(() => {
		const main = document.querySelector('main')!;
		const duplicate = [...main.querySelectorAll('button')].filter(
			(button) => button.textContent?.trim() === 'Dupliquer' && button.offsetParent !== null
		);
		const end = duplicate.at(-1)!.getBoundingClientRect().bottom - main.getBoundingClientRect().top + main.scrollTop;
		return {
			document: document.documentElement.scrollWidth,
			main: main.scrollWidth,
			tall: document.documentElement.scrollHeight,
			// A short tab does not fill the screen: nothing comes after it either.
			after: main.scrollHeight <= main.clientHeight ? 0 : main.scrollHeight - end,
		};
	});

test.describe('An event on a phone', () => {
	// The session cookie is Secure, and WebKit does not keep it on http://localhost.
	test.skip(({ browserName }) => browserName === 'webkit');
	test.use({ viewport: PHONE, hasTouch: true });

	test.beforeEach(async ({ page }) => {
		// The dev server compiles these pages the first time they are opened.
		test.slow();
		await page.goto('/login');
		await page.locator('#email').fill(EMAIL);
		await page.locator('#password').fill(PASSWORD);
		await page.locator('button[type="submit"]').click();
		await page.waitForURL('**/admin');
	});

	test('is as wide as the screen on every tab, and stops at its end', async ({ page }) => {
		await page.goto('/admin/events');
		await page.locator('main a[href^="/admin/events/"]:visible').first().click();
		const tabs = page.getByRole('tablist', { name: 'Sections de l’événement' }).getByRole('tab');
		await expect(tabs.first()).toBeVisible();

		for (const tab of await tabs.all()) {
			const name = (await tab.textContent())!.trim();
			await tab.click();
			await expect(tab).toHaveAttribute('aria-selected', 'true');
			await expect(page.locator(`#${await tab.getAttribute('aria-controls')}`)).toBeVisible();
			await expect(tab, name).toBeInViewport({ ratio: 0.99 });

			// Again until it holds: some tabs load what they show.
			await expect(async () => {
				const { document, main, tall, after } = await measure(page);
				expect({ document, main, tall }, name).toEqual({ document: PHONE.width, main: PHONE.width, tall: PHONE.height });
				expect(after, name).toBeLessThanOrEqual(40);
			}).toPass({ timeout: 10_000 });
		}
	});

	test('has a menu that follows the finger, and closes only from its top', async ({ page, browserName }) => {
		test.skip(browserName !== 'chromium', 'Only Chromium can be given the gesture of a finger');
		// On its side: the menu is taller than the screen there, whoever is signed in.
		await page.setViewportSize({ width: 844, height: 390 });
		await page.locator('header button[aria-label*="menu" i]').click();
		const menu = page.getByRole('dialog', { name: 'Menu' });
		await expect(menu).toBeInViewport({ ratio: 0.99 });

		const finger = await page.context().newCDPSession(page);
		/**
		 * Down the screen, or up with less than 0. Point by point: without a window, Chromium's own
		 * `synthesizeScrollGesture` puts the finger down and lifts it without moving it.
		 */
		const drag = async (distance: number) => {
			const from = distance > 0 ? 120 : 330;
			const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
				finger.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x: 422, y }] });
			await send('touchStart', from);
			for (let step = 1; step <= 12; step++) await send('touchMove', from + (distance * step) / 12);
			await send('touchEnd');
		};
		const place = () => menu.evaluate((element) => element.scrollTop);

		const signOut = menu.getByRole('button', { name: 'Déconnexion' });
		await expect(signOut).not.toBeInViewport();
		await expect(async () => {
			await drag(-200);
			await expect(signOut).toBeInViewport({ ratio: 0.99, timeout: 500 });
		}).toPass({ timeout: 15_000 });

		const low = await place();
		await drag(100);
		expect(await place()).toBeLessThan(low);
		await expect(menu).toBeVisible();

		await menu.evaluate((element) => { element.scrollTop = 0; });
		await drag(150);
		await expect(menu).toHaveCount(0);
	});
});

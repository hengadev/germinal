import { test, expect, type Page } from '@playwright/test';

// The admin of the mock-data mode, as playwright.config.ts gives it to the server
const EMAIL = process.env.MOCK_ADMIN_EMAIL || 'playwright@test.dev';
const PASSWORD = process.env.MOCK_ADMIN_PASSWORD || 'playwright123';

// Both layouts draw the page, and only one of the two copies is on screen.
const seen = { visible: true };

async function fillCategory(page: Page, name: string) {
	const form = page.locator('form[action="?/createCategory"]').filter(seen);
	for (const field of ['name', 'displayNameFr', 'displayNameEn', 'slug']) {
		await form.locator(`[name="${field}"]`).fill(name);
	}
	await form.getByRole('button', { name: 'Créer la Catégorie' }).click();
}

test.describe('Équipe', () => {
	// The session cookie is Secure, and WebKit does not keep it on http://localhost.
	test.skip(({ browserName }) => browserName === 'webkit');

	test.beforeEach(async ({ page }) => {
		// The dev server compiles these pages the first time they are opened.
		test.slow();
		await page.goto('/login');
		await page.locator('#email').fill(EMAIL);
		await page.locator('#password').fill(PASSWORD);
		await page.locator('button[type="submit"]').click();
		await page.waitForURL('**/admin');

		await page.goto('/admin/team');
		await page.getByRole('button', { name: 'Catégories', exact: true }).filter(seen).click();
		await page.getByRole('button', { name: 'Nouvelle Catégorie' }).filter(seen).click();
	});

	// The page used to stop for good as soon as the server answered.
	test('says once that a category is saved, and stays usable', async ({ page }, info) => {
		const name = `essai-${info.workerIndex}-${Date.now()}`;
		await fillCategory(page, name);

		const said = page.getByText(`Catégorie "${name}" créée avec succès`).filter(seen);
		await expect(said.first()).toBeVisible();
		// On a computer, two Toasters lie one on the other: count in the first.
		await expect(page.locator('.fixed.bottom-4.right-4').filter({ has: said.first() }).first().getByText(name)).toHaveCount(1);

		await page.getByRole('tab', { name: 'Rôles' }).filter(seen).click();
		await expect(page.getByRole('heading', { name: 'Rôles du staff' }).filter(seen)).toBeVisible();
	});

	test('keeps in the window the reason of a refusal', async ({ page }) => {
		// Refused by the browser first: a capital letter in the Slug field
		const form = page.locator('form[action="?/createCategory"]').filter(seen);
		await form.evaluate((element: HTMLFormElement) => { element.noValidate = true; });
		await fillCategory(page, 'Avec Espace');

		await expect(form.getByRole('alert')).toHaveText('Le slug ne doit contenir que des lettres minuscules, des chiffres et des tirets');
		await expect(form.locator('[name="name"]')).toHaveValue('Avec Espace');
	});
});

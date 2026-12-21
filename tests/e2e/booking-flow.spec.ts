import { test, expect } from '@playwright/test';

// Mock-data constants (from src/lib/mock-data.ts)
const SPOTLIGHT_ID = '1';
// General Admission session for the spotlight event
const SESSION_ID = '550e8400-e29b-41d4-a716-446655440001';
const BOOKING_URL = `/events/${SPOTLIGHT_ID}/book/${SESSION_ID}`;

// The spotlight event is excluded from the /events listing, so use a different one.
// "Tech Innovation Summit" (id: '2') is non-spotlight and appears in the listing.
const LISTING_ID = '2';
const LISTING_TITLE_EN = 'Tech Innovation Summit';

// ---------------------------------------------------------------------------
// Events listing
// ---------------------------------------------------------------------------

test.describe('Events listing page', () => {
	test('renders page heading and event cards', async ({ page }) => {
		await page.goto('/events');
		// h1 exists (text is locale-dependent; don't assert specific string)
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		// Playwright's en-US locale reads the site in English
		await expect(page.getByText(LISTING_TITLE_EN)).toBeVisible();
	});

	test('event card navigates to event detail', async ({ page }) => {
		await page.goto('/events');
		// Use the link href to target the right card (avoids ambiguity in card text)
		await page.locator(`a[href="/events/${LISTING_ID}"]`).first().click();
		await expect(page).toHaveURL(`/events/${LISTING_ID}`);
	});
});

// ---------------------------------------------------------------------------
// Event detail page
// ---------------------------------------------------------------------------

test.describe('Event detail page', () => {
	test.beforeEach(async ({ page }) => {
		// Use the listing event — spotlight is accessible too but this is more representative
		await page.goto(`/events/${LISTING_ID}`);
	});

	test('renders an h1 hero heading', async ({ page }) => {
		// The title is the Event's own text; just verify the element exists.
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	});

	test('has back-to-all-events link', async ({ page }) => {
		// Check by href; link text is i18n so don't assert specific wording
		await expect(page.locator('a[href="/events"]').first()).toBeVisible();
	});

	test('back link returns to events listing', async ({ page }) => {
		await page.locator('a[href="/events"]').first().click();
		await expect(page).toHaveURL('/events');
	});
});

// ---------------------------------------------------------------------------
// Spotlight — leads to its Event's page, which books inline (no modal)
// ---------------------------------------------------------------------------

test.describe('Spotlight page', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/spotlight');
	});

	test('leads to the Event page and its Book section', async ({ page }) => {
		await expect(page).toHaveURL(`/events/${SPOTLIGHT_ID}`);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
		await expect(page.getByRole('heading', { name: 'Book', level: 2 })).toBeVisible();
	});

	test('the first screen\'s Book link jumps to the booking', async ({ page }) => {
		await page.getByRole('link', { name: /^Book/ }).first().click();
		await expect(page).toHaveURL(`/events/${SPOTLIGHT_ID}#reserver`);
	});

	test('the booking asks for the party, the day and the time', async ({ page }) => {
		await expect(page.getByRole('group', { name: 'How many of you?' })).toBeVisible();
		// The mock Spotlight has a single day: it comes already picked,
		// with its first time.
		const day = page.getByRole('group', { name: 'Which day?' }).getByRole('radio');
		await expect(day).toHaveCount(1);
		await expect(day).toBeChecked();
		await expect(
			page.getByRole('group', { name: 'What time?' }).getByRole('radio').first()
		).toBeChecked();
	});

	test('a chosen time opens the guest details', async ({ page }) => {
		await expect(page.getByRole('group', { name: 'Your details' })).toBeVisible();
		await expect(page.getByLabel('First name')).toBeVisible();
		await expect(page.getByLabel('Last name')).toBeVisible();
		await expect(page.getByRole('textbox', { name: /^Email/ })).toBeVisible();
	});

	test('the booking button waits for the names and a valid email', async ({ page }) => {
		// Not clicked: it would create a Reservation and go to Stripe.
		const submit = page.locator('#reserver button[type="submit"]');
		await expect(submit).toBeDisabled();

		await page.getByLabel('First name').fill('Test');
		await page.getByLabel('Last name').fill('User');
		await expect(submit).toBeDisabled(); // email still missing

		await page.getByRole('textbox', { name: /^Email/ }).fill('not-an-email');
		await expect(submit).toBeDisabled();

		await page.getByRole('textbox', { name: /^Email/ }).fill('test@playwright.dev');
		await expect(submit).toBeEnabled();
	});
});

// ---------------------------------------------------------------------------
// Standalone booking page — mock mode (isMockMode: true)
// ---------------------------------------------------------------------------

test.describe('Booking page (mock mode)', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto(BOOKING_URL);
	});

	test('renders form and demo-mode banner', async ({ page }) => {
		await expect(page.getByRole('heading', { name: 'Book Tickets', level: 1 })).toBeVisible();
		// Demo mode banner is always visible on the standalone booking page
		await expect(page.getByText(/demo mode/i)).toBeVisible();
		await expect(page.getByLabel('First name')).toBeVisible();
		await expect(page.getByLabel('Last name')).toBeVisible();
		await expect(page.getByRole('textbox', { name: /^Email/ })).toBeVisible();
		await expect(page.getByLabel('Number of Tickets')).toBeVisible();
	});

	test('submit button is disabled until the names and email are filled', async ({ page }) => {
		const submit = page.getByRole('button', { name: 'Book (Demo)' });
		await expect(submit).toBeDisabled();

		await page.getByLabel('First name').fill('Test');
		await page.getByLabel('Last name').fill('User');
		await expect(submit).toBeDisabled(); // email still missing

		await page.getByRole('textbox', { name: /^Email/ }).fill('test@playwright.dev');
		await expect(submit).toBeEnabled();
	});

	test('submitting valid form shows mock-mode success screen', async ({ page }) => {
		await page.getByLabel('First name').fill('Playwright');
		await page.getByLabel('Last name').fill('Tester');
		await page.getByRole('textbox', { name: /^Email/ }).fill('pw@playwright.dev');
		await page.getByRole('button', { name: 'Book (Demo)' }).click();

		// Success screen shows demo-mode copy and a "Back to event" link
		await expect(
			page.getByText(/demo mode.*your booking would be confirmed/i)
		).toBeVisible({ timeout: 5000 });
		await expect(page.getByRole('link', { name: /back to event/i })).toBeVisible();
	});

	test('promo code input is visible', async ({ page }) => {
		await expect(page.getByPlaceholder(/SUMMER20/)).toBeVisible();
		// The server renders French, then the page switches to the browser's
		// English: wait for English rather than catch the French before it.
		await expect(page.getByRole('button', { name: 'Apply' })).toBeVisible();
	});
});

// ---------------------------------------------------------------------------
// Contact form
// ---------------------------------------------------------------------------

test.describe('Contact form', () => {
	test.beforeEach(async ({ page }) => {
		await page.goto('/contact');
	});

	test('renders contact form with all required fields', async ({ page }) => {
		await expect(page.getByRole('heading', { name: /get in touch/i, level: 1 })).toBeVisible();
		await expect(page.getByLabel('Name')).toBeVisible();
		await expect(page.getByLabel('Email')).toBeVisible();
		await expect(page.getByLabel(/tell us/i)).toBeVisible();
		await expect(page.getByRole('button', { name: /send message/i })).toBeVisible();
	});

	test('renders inquiry type filter buttons', async ({ page }) => {
		await expect(page.getByRole('button', { name: /collaboration/i })).toBeVisible();
		await expect(page.getByRole('button', { name: /new project/i })).toBeVisible();
	});
});

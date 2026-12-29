/**
 * The language that the page declares once it runs in the browser: the public site follows the
 * visitor, the login, Admin and Staff stay in French.
 */
import { render } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { locale, waitLocale } from 'svelte-i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RootLayout from '../../src/routes/+layout.svelte';
import { page } from './app-state.ts';

const children = createRawSnippet(() => ({ render: () => '<p>La page</p>' }));

async function declared(routeId: string | null, address: string, browser: string) {
	vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(browser);
	page.url = new URL(address);
	page.route.id = routeId;
	document.documentElement.lang = '';
	render(RootLayout, { children });
	await waitLocale();
	await tick();
	return document.documentElement.lang;
}

afterEach(async () => {
	vi.restoreAllMocks();
	page.url = new URL('http://localhost/');
	page.route.id = null;
	await locale.set('fr');
});

describe.each([
	['en-US', 'en'],
	['fr-FR', 'fr'],
])('in a browser set to %s', (browser, visitors) => {
	it.each([
		['/(auth)/login', 'https://admin.germinalstudio.co/login'],
		['/(auth)/forgot-password', 'https://staff.germinalstudio.co/forgot-password'],
		['/(auth)/admin/reset-password/[token]', 'https://admin.germinalstudio.co/admin/reset-password/abc'],
		['/(admin)/admin', 'https://admin.germinalstudio.co/admin'],
		['/(staff)/staff', 'https://staff.germinalstudio.co/staff'],
		[null, 'https://staff.germinalstudio.co/nothing'],
	])('stays in French: %s', async (routeId, address) => {
		expect(await declared(routeId, address, browser)).toBe('fr');
	});

	it('follows the visitor on the public site', async () => {
		expect(await declared('/(public)/events', 'https://germinalstudio.co/events', browser)).toBe(visitors);
		expect(await declared(null, 'https://germinalstudio.co/nothing', browser)).toBe(visitors);
	});
});

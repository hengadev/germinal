// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminLayout from '../../src/routes/(admin)/+layout.svelte';
import { newPhone } from '../fixtures/phone-storage.ts';
import InLayout from './InLayout.svelte';
import { menuItem, menuItems, openMenu } from './row-menu.ts';
import { pressTab } from './tab-key.ts';

const ADMIN = {
	user: { id: 'a1', email: 'livio@example.com', role: 'admin', createdAt: new Date() },
	staffPortalUrl: 'https://staff.example.com',
	moneyAlertsTotal: 0,
	newDemandesCount: 0
};

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
	newPhone();
	render(InLayout, { layout: AdminLayout as never, data: ADMIN });
});
afterEach(() => vi.unstubAllGlobals());

const menu = () => screen.queryByRole('menu', { hidden: true });
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });

describe('the menu of the account, by keyboard', () => {
	const account = () => within(screen.getByRole('complementary')).getByRole('button', { name: 'Options utilisateur' });

	it.each([['beside its name'], ['on the narrow sidebar']])('takes the keyboard and gives it back, %s', async (where) => {
		if (where === 'on the narrow sidebar') {
			await fireEvent.click(screen.getByRole('button', { name: 'Réduire la barre latérale' }));
		}
		await openMenu(account());
		await waitFor(() => expect(document.activeElement).toBe(menuItem('Voir le site')));
		expect(account()).toHaveAttribute('aria-expanded', 'true');

		await press('ArrowDown');
		await waitFor(() => expect(document.activeElement).toBe(menuItem('Portail Staff')));
		await press('ArrowUp');
		await waitFor(() => expect(document.activeElement).toBe(menuItem('Voir le site')));

		await press('Escape');
		await waitFor(() => expect(menu()).toBeNull());
		await waitFor(() => expect(document.activeElement).toBe(account()));
	});

	it('keeps Tab inside', async () => {
		await openMenu(account());
		await waitFor(() => expect(document.activeElement).toBe(menuItem('Voir le site')));
		await pressTab();
		await pressTab({ shift: true });
		expect(menu()).not.toBeNull();
		expect(document.activeElement).toBe(menuItem('Voir le site'));
	});

	it('holds what it led to before', async () => {
		await openMenu(account());
		expect(menuItems().map((item) => item.textContent!.trim())).toEqual([
			'Voir le site',
			'Portail Staff',
			'Changer le mot de passe',
			'Mode sombre',
			'Déconnexion'
		]);
		expect(menuItem('Voir le site')).toHaveAttribute('target', '_blank');
		expect(menuItem('Changer le mot de passe')).toHaveAttribute('href', '/admin/change-password');
	});

	it('signs out with a form that stays once the menu is gone', async () => {
		const sent: string[] = [];
		vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (this: HTMLFormElement) {
			sent.push(`${this.method} ${new URL(this.action).pathname} ${this.isConnected}`);
		});
		await openMenu(account());
		await fireEvent.keyDown(menuItem('Déconnexion'), { key: 'Enter' });
		await waitFor(() => expect(menu()).toBeNull());
		expect(sent).toEqual(['post /logout true']);
		vi.restoreAllMocks();
	});
});

describe('the menu ☰, by keyboard', () => {
	const burger = () => screen.getByRole('button', { name: 'Menu' });
	const panel = () => screen.queryByRole('dialog', { name: 'Menu' });
	async function open() {
		burger().focus();
		await fireEvent.click(burger());
		await waitFor(() => expect(panel()!.contains(document.activeElement)).toBe(true));
		return panel()!;
	}

	it('has a name and a button « Fermer », which gives the keyboard back to ☰', async () => {
		const opened = await open();
		await fireEvent.click(within(opened).getByRole('button', { name: 'Fermer' }));
		await waitFor(() => expect(panel()).toBeNull());
		expect(document.activeElement).toBe(burger());
	});

	it('keeps Tab inside, both ways', async () => {
		const opened = await open();
		await waitFor(() => expect(within(opened).getByRole('button', { name: 'Fermer' })).toBeVisible());
		await pressTab({ shift: true });
		expect(opened.contains(document.activeElement)).toBe(true);
		await pressTab();
		expect(document.activeElement).toBe(within(opened).getByRole('button', { name: 'Fermer' }));
	});

	it.each([['in it'], ['on nothing']])('closes on Escape, the keyboard %s', async (where) => {
		await open();
		if (where === 'on nothing') (document.activeElement as HTMLElement).blur();
		await press('Escape');
		await waitFor(() => expect(panel()).toBeNull());
		expect(document.activeElement).toBe(burger());
	});

	it('is out of reach while it is closed', async () => {
		const opened = await open();
		// jsdom does not write the property as an attribute.
		expect(opened.inert).toBe(false);
		await press('Escape');
		await waitFor(() => expect(opened.inert).toBe(true));
	});
});

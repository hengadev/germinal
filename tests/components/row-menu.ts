/** The ⋮ of a row, as the tests press it: opened and chosen with the keyboard or the mouse. */
import { fireEvent, screen, waitFor } from '@testing-library/svelte';
import { expect } from 'vitest';

export const menuName = (name: string) => `Actions pour ${name}`;

/**
 * jsdom lays nothing out, so the library believes the menu is out of sight (`hidden`), where
 * names are not computed: an item is found by the words it shows.
 */
export const menuItems = () => screen.queryAllByRole('menuitem', { hidden: true });
export function menuItem(label: string): HTMLElement {
	const item = menuItems().find((one) => {
		const own = document.getElementById(one.getAttribute('aria-labelledby') ?? '') ?? one;
		return own.textContent!.trim() === label;
	});
	if (!item) throw new Error(`No « ${label} » in the menu`);
	return item;
}

export async function openMenu(trigger: HTMLElement) {
	trigger.focus();
	await fireEvent.keyDown(trigger, { key: 'Enter' });
	await screen.findByRole('menu', { hidden: true });
}

/** Opens the ⋮ and chooses: the menu has closed when this returns. */
export async function choose(trigger: HTMLElement, item: string) {
	await openMenu(trigger);
	await fireEvent.keyDown(menuItem(item), { key: 'Enter' });
	await waitFor(() => expect(screen.queryByRole('menu', { hidden: true })).toBeNull());
}

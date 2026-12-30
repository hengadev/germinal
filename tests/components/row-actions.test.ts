/**
 * The ⋮ of a row: the keyboard, what each kind of action does, the reason of one that cannot be
 * done, and where the keyboard goes when the row is gone. Driven through Équipe, Rôles.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import RowActions from '../../src/lib/components/admin/RowActions.svelte';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import { accept, received, refuse, update } from './app-forms.ts';
import { choose, menuItem, menuItems, menuName, openMenu } from './row-menu.ts';
import { toastsShown } from './toasts.ts';
import WithToasts from './WithToasts.svelte';

const role = (id: string, name: string, more: object = {}) => ({
	id, name, permissions: [], archivedAt: null, assignmentCount: 0, peopleCount: 0, ...more
});
const roles = [role('a', 'Accueil'), role('b', 'Bar'), role('c', 'Cuisine', { assignmentCount: 2, peopleCount: 1 })];

const menu = (name: string) => within(screen.getByRole('list', { name: 'Rôles' })).getByRole('button', { name: menuName(name) });
const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
const item = menuItem;

describe('the ⋮ of a row, by keyboard', () => {
	beforeEach(() => {
		received.length = 0;
		render(WithToasts, { component: RolesTab, roles });
	});

	it('is named after the row, and says the actions in words, the one that removes last after a line', async () => {
		await openMenu(menu('Accueil'));
		expect(menuItems().map((i) => i.textContent!.trim())).toEqual(['Modifier', 'Archiver', 'Supprimer']);
		expect(screen.getByRole('separator', { hidden: true }).nextElementSibling).toBe(item('Supprimer'));
	});

	it('goes with the arrows and the first letters, and gives the keyboard back at Escape', async () => {
		await openMenu(menu('Accueil'));
		await waitFor(() => expect(item('Modifier')).toHaveFocus());
		await press('ArrowDown');
		await waitFor(() => expect(item('Archiver')).toHaveFocus());
		await press('s');
		await waitFor(() => expect(item('Supprimer')).toHaveFocus());
		await press('Escape');
		await waitFor(() => expect(screen.queryByRole('menu', { hidden: true })).toBeNull());
		await waitFor(() => expect(menu('Accueil')).toHaveFocus());
		expect(received).toHaveLength(0);
	});

	it('opens a window, and gets the keyboard back when it is closed', async () => {
		await choose(menu('Cuisine'), 'Archiver');
		const window = await screen.findByRole('dialog', { name: 'Archiver le rôle « Cuisine » ?' });
		await fireEvent.click(within(window).getByRole('button', { name: 'Annuler' }));
		await waitFor(() => expect(menu('Cuisine')).toHaveFocus());
		expect(received).toHaveLength(0);
	});

	it('posts its form once, from outside the menu', async () => {
		accept('Rôle archivé');
		await choose(menu('Accueil'), 'Archiver');
		await waitFor(() => expect(toastsShown()).toEqual(['Rôle archivé']));
		expect(received.map((form) => form.get('id'))).toEqual(['a']);
		expect(menu('Accueil')).toHaveFocus();
	});

	it('says why an action is refused, and keeps the keyboard on the row', async () => {
		refuse('Rôle introuvable');
		await choose(menu('Accueil'), 'Archiver');
		await waitFor(() => expect(toastsShown()).toEqual(['Rôle introuvable']));
		expect(menu('Accueil')).toHaveFocus();
	});

	it('gives the keyboard to the form under the row’s own ⋮ once it closes', async () => {
		await choose(menu('Bar'), 'Modifier');
		await fireEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
		await waitFor(() => expect(menu('Bar')).toHaveFocus());
	});
});

describe('when the row goes away', () => {
	beforeEach(() => {
		received.length = 0;
	});
	/** The page is read again without its first role. */
	const gone = (rerender: (props: { roles: typeof roles }) => Promise<void>) =>
		update.mockImplementationOnce(async () => rerender({ roles: roles.slice(1) }));

	it('the keyboard goes to the ⋮ of the next one, after a form', async () => {
		const { rerender } = render(WithToasts, { component: RolesTab, roles });
		accept('Rôle archivé');
		gone(rerender);
		await choose(menu('Accueil'), 'Archiver');
		await waitFor(() => expect(menu('Bar')).toHaveFocus());
	});

	it('and after a question', async () => {
		const { rerender } = render(WithToasts, { component: RolesTab, roles });
		accept('Rôle supprimé');
		gone(rerender);
		await choose(menu('Accueil'), 'Supprimer');
		const window = await screen.findByRole('dialog');
		await fireEvent.click(within(window).getByRole('button', { name: 'Supprimer le rôle' }));
		await waitFor(() => expect(menu('Bar')).toHaveFocus());
	});
});

describe('what a row has to offer', () => {
	const icon = (() => {}) as never;
	const run = vi.fn();
	const own = [
		{ label: 'Modifier', icon, run },
		{ label: 'Désactiver', icon, danger: true, refused: 'Vous ne pouvez pas désactiver votre propre compte', run }
	];

	it('says why an action cannot be done, to a screen reader too, and does nothing at Enter', async () => {
		run.mockReset();
		render(WithToasts, { component: RowActions, name: 'Demo Lambert', list: 'l', actions: own });
		await openMenu(screen.getByRole('button', { name: menuName('Demo Lambert') }));
		const refused = item('Désactiver');
		expect(refused).toHaveAttribute('aria-disabled', 'true');
		expect(refused).toHaveAccessibleDescription('Vous ne pouvez pas désactiver votre propre compte');
		await waitFor(() => expect(item('Modifier')).toHaveFocus());
		await press('ArrowDown');
		await waitFor(() => expect(refused).toHaveFocus());
		await press('Enter');
		expect(screen.getByRole('menu', { hidden: true })).toBeInTheDocument();
		expect(run).not.toHaveBeenCalled();
	});

	it('writes a single action, and on a card two or fewer, each saying its row', () => {
		render(WithToasts, { component: RowActions, name: 'Demo Lambert', list: 'l', actions: own, card: true });
		expect(screen.getAllByRole('button').map((b) => [b.textContent!.trim(), b.getAttribute('aria-label')])).toEqual([
			['Modifier', 'Modifier Demo Lambert']
		]);
	});
});

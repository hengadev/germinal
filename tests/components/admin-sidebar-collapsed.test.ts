import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';
import AdminSidebar from '../../src/routes/(admin)/AdminSidebar.svelte';

const data = {
	user: { id: 'u-1', email: 'a@example.test', role: 'admin', createdAt: new Date() },
	staffPortalUrl: 'https://staff.example.test',
	moneyAlertsTotal: 6,
	newDemandesCount: 0
};

describe('admin side menu, closed', () => {
	beforeEach(() => {
		localStorage.clear();
	});

	it('stays closed after a reload and names its counted pages in full', async () => {
		localStorage.setItem('admin-sidebar-collapsed', 'true');
		render(AdminSidebar, { props: { data } });

		await waitFor(() =>
			expect(screen.getByRole('button', { name: 'Agrandir la barre latérale' })).toBeInTheDocument()
		);
		expect(screen.getByRole('link', { name: 'À traiter, 6 à voir' })).toBeInTheDocument();
	});

	it('remembers the choice when it is changed', async () => {
		render(AdminSidebar, { props: { data } });

		await fireEvent.click(screen.getByRole('button', { name: 'Réduire la barre latérale' }));

		expect(localStorage.getItem('admin-sidebar-collapsed')).toBe('true');
	});

	it('folds beside its name, and opens again on the « G », the keyboard staying on the button', async () => {
		render(AdminSidebar, { props: { data } });
		const header = () => screen.getByRole('complementary').firstElementChild as HTMLElement;

		const fold = screen.getByRole('button', { name: 'Réduire la barre latérale' });
		expect(header()).toContainElement(fold);
		fold.focus();
		await fireEvent.click(fold);

		const open = await screen.findByRole('button', { name: 'Agrandir la barre latérale' });
		expect(open).toHaveTextContent('G');
		await waitFor(() => expect(open).toHaveFocus());

		await fireEvent.click(open);
		await waitFor(() => expect(screen.getByRole('button', { name: 'Réduire la barre latérale' })).toHaveFocus());
		expect(localStorage.getItem('admin-sidebar-collapsed')).toBe('false');
	});

	it('changes the theme from the menu of the account, which stays open', async () => {
		render(AdminSidebar, { props: { data } });
		const account = screen.getByRole('button', { name: 'Options utilisateur' });
		account.focus();
		await fireEvent.keyDown(account, { key: 'Enter' });
		const item = (label: string) =>
			screen.getAllByRole('menuitem', { hidden: true }).find((one) => one.textContent!.trim() === label);

		await fireEvent.keyDown(item('Mode sombre')!, { key: 'Enter' });

		await waitFor(() => expect(item('Mode clair')).toBeDefined());
		expect(localStorage.getItem('admin-dark-mode')).toBe('true');
		await fireEvent.keyDown(item('Mode clair')!, { key: 'Enter' });
		expect(localStorage.getItem('admin-dark-mode')).toBe('false');
	});
});

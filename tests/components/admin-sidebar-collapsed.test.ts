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
});

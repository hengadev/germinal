import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Team from '../../src/routes/(admin)/admin/events/[id]/Team.svelte';
import WithToasts from './WithToasts.svelte';

const person = {
	id: 'a1',
	userId: 'longue',
	createdAt: '2026-01-05T10:00:00Z',
	grantedPermissions: ['scan_check_in'],
	withdrawnPermissions: [],
	staffRole: { id: 'porte', name: 'Porte', permissions: ['guest_list'] },
	user: { firstName: 'Marie-Antoinette-Joséphine', lastName: 'de la Rochefoucauld', email: 'marie-antoinette.de-la-rochefoucauld@example.com', role: 'user' }
};
const name = `${person.user.firstName} ${person.user.lastName}`;

describe('the Staff of an Event on a phone', () => {
	beforeEach(() => {
		vi.stubGlobal('matchMedia', () => ({ matches: false }));
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) =>
				Response.json(url.endsWith('/events/dinner/staff') ? [person] : url.includes('staff-roles') ? [person.staffRole] : [])
			)
		);
	});
	afterEach(() => vi.unstubAllGlobals());

	const open = async () => {
		render(WithToasts, { component: Team, data: { event: { id: 'dinner' }, textMessages: false }, eventStaff: [] });
		return within(await screen.findByRole('article', { name }));
	};

	it('says on a card what the row says, with the actions in words', async () => {
		const card = await open();

		expect(screen.queryByRole('table')).toBeNull();
		expect(card.getAllByRole('term').map((term) => term.textContent!.trim())).toEqual(['Rôle', 'Assigné le']);
		expect(card.getByRole('combobox', { name: `Rôle de ${name}` })).toHaveValue('porte');
		expect(card.getByText(/^\+ /)).toBeInTheDocument();
		expect(card.getByText(person.user.email)).toBeInTheDocument();
		expect(card.getByText('Compte désactivé')).toBeInTheDocument();
		expect(card.getByRole('button', { name: `Ajuster les permissions de ${name}` })).toHaveTextContent(/^Ajuster$/);
		expect(card.getByRole('button', { name: `Retirer ${name} de l’événement` })).toHaveTextContent('Retirer de l’événement');
	});

	it('opens the permissions once, under the card, and gives the keyboard and the card back', async () => {
		const broughtBack = vi.fn();
		Element.prototype.scrollIntoView = broughtBack;
		const card = await open();
		const adjust = card.getByRole('button', { name: `Ajuster les permissions de ${name}` });
		await fireEvent.click(adjust);
		expect(screen.getAllByText(`Permissions de ${name}`)).toHaveLength(1);

		const cancel = screen.getByRole('button', { name: 'Annuler' });
		cancel.focus();
		await fireEvent.click(cancel);
		await waitFor(() => expect(adjust).toHaveFocus());
		expect(broughtBack.mock.contexts).toEqual([screen.getByRole('article', { name })]);
		Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
	});
});

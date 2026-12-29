/**
 * The permissions of a Staff Role, and of one person on one Event: the form shows what will be
 * saved, and posts it.
 */
import { choose, menuItems, openMenu } from './row-menu.ts';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Team from '../../src/routes/(admin)/admin/events/[id]/Team.svelte';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import { STAFF_PERMISSION_LINES_FR } from '../../src/lib/staff/permissions';
import WithToasts from './WithToasts.svelte';
import { accept, received } from './app-forms.ts';

const role = (over: object = {}) => ({
	id: 'photo',
	name: 'Photographe',
	permissions: ['tasks'],
	archivedAt: null,
	assignmentCount: 0,
	peopleCount: 0,
	...over,
});

const button = (name: string) => screen.getByRole('button', { name });
const box = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const guestList = () => box('Liste des invités');
const reason = () =>
	document.getElementById(guestList().getAttribute('aria-describedby')!.split(' ')[1] ?? '')?.textContent ?? null;

/** Ticking two permissions that need the guest list, then only one, then none. */
async function locksAndFrees() {
	expect(guestList().checked).toBe(false);
	expect(guestList().disabled).toBe(false);
	expect(reason()).toBeNull();

	await fireEvent.click(box('Check-in par scan'));
	await fireEvent.click(box('Déplacer'));
	expect(guestList().checked).toBe(true);
	expect(guestList().disabled).toBe(true);
	expect(reason()).toBe('Nécessaire pour : Check-in par scan, Déplacer');

	await fireEvent.click(box('Déplacer'));
	expect(reason()).toBe('Nécessaire pour : Check-in par scan');

	// Nothing keeps it any more: the box goes back to what was ticked by hand.
	await fireEvent.click(box('Check-in par scan'));
	expect(guestList().checked).toBe(false);
	expect(guestList().disabled).toBe(false);
}

function inGroups() {
	const groups = screen.getAllByRole('group').map((group) => group.querySelector('legend')!.textContent);
	expect(groups).toEqual(['Accueil', 'Réservations', 'Argent', 'Cuisine et tâches']);
	const money = screen.getByRole('group', { name: 'Argent' });
	expect(within(money).getByText(STAFF_PERMISSION_LINES_FR.cancel_refund)).toBeVisible();
}

beforeEach(() => {
	received.length = 0;
});

describe('Rôles, a new role', () => {
	beforeEach(async () => {
		render(WithToasts, { component: RolesTab, roles: [] });
		await fireEvent.click(button('Nouveau rôle'));
	});

	it('locks the guest list as long as a ticked permission needs it', locksAndFrees);

	it('shows the four groups, with a line under each permission', inGroups);

	it('posts what was ticked, without the locked box that the server adds', async () => {
		accept('Rôle créé');
		await fireEvent.input(screen.getByLabelText('Nom'), { target: { value: 'Accueil' } });
		await fireEvent.click(box('Tâches'));
		await fireEvent.click(box('Check-in par scan'));
		await fireEvent.click(button('Créer'));

		await waitFor(() => expect(received).toHaveLength(1));
		expect(received[0].getAll('permissions')).toEqual(['scan_check_in', 'tasks']);
	});
});

describe('Rôles, a role', () => {
	const menuOf = () => button('Actions pour Photographe');
	const open = async (over: object = {}) => {
		render(WithToasts, { component: RolesTab, roles: [role(over)] });
		await choose(menuOf(), 'Modifier');
	};

	it('locks the guest list as long as a ticked permission needs it', async () => {
		await open();
		await locksAndFrees();
		inGroups();
	});

	it('posts what was ticked, without the locked box that the server adds', async () => {
		accept('Rôle mis à jour');
		await open({ permissions: ['tasks', 'guest_list', 'move'] });
		expect(guestList().disabled).toBe(true);
		await fireEvent.click(button('Enregistrer'));

		await waitFor(() => expect(received).toHaveLength(1));
		expect(received[0].getAll('permissions')).toEqual(['move', 'tasks']);
	});

	it.each(['Annuler', 'Enregistrer'])('gives the keyboard back to the ⋮ after « %s »', async (name) => {
		accept('Rôle mis à jour');
		await open();
		button(name).focus();
		await fireEvent.click(button(name));
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull());
		await waitFor(() => expect(menuOf()).toHaveFocus());
	});

	it.each([
		[2, 3, 'S’applique tout de suite aux 2 personnes qui ont ce rôle.'],
		[1, 2, 'S’applique tout de suite à la personne qui a ce rôle.'],
	])('says above « Enregistrer » that %i people are concerned', async (peopleCount, assignmentCount, sentence) => {
		await open({ peopleCount, assignmentCount });
		expect(screen.getByText(sentence)).toBeVisible();
	});

	it('says nothing of the people of a role never used', async () => {
		await open();
		expect(screen.queryByText(/^S’applique/)).toBeNull();
	});
});

describe('Rôles, who uses a role', () => {
	const roles = [
		role({ id: 'a', name: 'Responsable', assignmentCount: 2, peopleCount: 2 }),
		role({ id: 'b', name: 'Bar', assignmentCount: 1, peopleCount: 1 }),
		role({ id: 'c', name: 'Salle' }),
		role({ id: 'd', name: 'Ancien', assignmentCount: 3, peopleCount: 1, archivedAt: new Date() }),
	];
	const line = (name: string) => screen.getByText(name).closest('tr')!;

	beforeEach(() => {
		render(WithToasts, { component: RolesTab, roles });
	});

	it('says how many times each is used, and offers to delete only one never used', async () => {
		expect(line('Responsable')).toHaveTextContent('Utilisé 2 fois');
		expect(line('Bar')).toHaveTextContent('Utilisé 1 fois');
		expect(line('Salle')).toHaveTextContent('Jamais utilisé');
		expect(screen.getByText('Ancien').parentElement).toHaveTextContent('Utilisé 3 fois');
		for (const [name, offered] of [['Salle', ['Modifier', 'Archiver', 'Supprimer']], ['Responsable', ['Modifier', 'Archiver']]] as const) {
			await openMenu(within(line(name)).getByRole('button', { name: `Actions pour ${name}` }));
			expect(menuItems().map((item) => item.textContent!.trim())).toEqual(offered);
			await fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
			await waitFor(() => expect(menuItems()).toEqual([]));
		}
	});

	it('asks before archiving a role in use, and says what will happen', async () => {
		await choose(within(line('Responsable')).getByRole('button', { name: 'Actions pour Responsable' }), 'Archiver');
		const window = await screen.findByRole('dialog');
		expect(window).toHaveTextContent(
			'Responsable est utilisé 2 fois. Ces personnes gardent leurs accès ; le rôle ne sera plus proposé.',
		);
		expect(received).toHaveLength(0);

		accept('Rôle archivé');
		await fireEvent.click(within(window).getByRole('button', { name: 'Archiver le rôle' }));
		await waitFor(() => expect(received).toHaveLength(1));
		expect(received[0].get('id')).toBe('a');
	});

	it('archives a role never used at once', async () => {
		accept('Rôle archivé');
		await choose(within(line('Salle')).getByRole('button', { name: 'Actions pour Salle' }), 'Archiver');
		await waitFor(() => expect(received).toHaveLength(1));
		expect(screen.queryByRole('dialog')).toBeNull();
	});
});

describe('Team tab, the access of a person', () => {
	const server = vi.fn<typeof fetch>();
	let withdrawn: string[];
	let granted: string[];
	const theo = { id: 'theo', firstName: 'Théo', lastName: 'Marchand', email: 'theo@example.com', role: 'staff' };
	const team = () => [
		{
			id: 'a1',
			userId: 'theo',
			user: theo,
			staffRole: { id: 'bar', name: 'Bar', permissions: ['tasks'] },
			grantedPermissions: granted,
			withdrawnPermissions: withdrawn,
			createdAt: '2027-01-01T10:00:00Z',
		},
	];

	beforeEach(() => {
		granted = [];
		withdrawn = [];
		server.mockImplementation(async (url, init) => {
			if (init?.method) return Response.json({});
			if (String(url).endsWith('/staff') && url !== '/api/admin/staff') return Response.json(team());
			return Response.json([]);
		});
		vi.stubGlobal('fetch', server);
	});
	afterEach(() => vi.unstubAllGlobals());

	const open = async () => {
		render(WithToasts, {
			component: Team,
			data: { event: { id: 'dinner' }, textMessages: false },
			eventStaff: [],
		});
		await fireEvent.click(await screen.findByRole('button', { name: 'Ajuster les permissions de Théo Marchand' }));
	};
	const patched = () =>
		server.mock.calls.flatMap(([, init]) => (init?.method === 'PATCH' ? [JSON.parse(String(init.body))] : []));

	it('locks the guest list as long as a ticked permission needs it', async () => {
		await open();
		await locksAndFrees();
		inGroups();
	});

	it('sends what it shows, the guest list included', async () => {
		await open();
		await fireEvent.click(box('Check-in par scan'));
		await fireEvent.click(button('Enregistrer'));

		await waitFor(() => expect(patched()).toHaveLength(1));
		expect(patched()[0]).toEqual({ userId: 'theo', permissions: ['tasks', 'guest_list', 'scan_check_in'] });
	});

	it.each(['Annuler', 'Enregistrer'])('gives the keyboard back to « Ajuster » after « %s »', async (name) => {
		await open();
		button(name).focus();
		await fireEvent.click(button(name));
		await waitFor(() => expect(screen.queryByRole('button', { name: 'Enregistrer' })).toBeNull());
		await waitFor(() => expect(button('Ajuster les permissions de Théo Marchand')).toHaveFocus());
	});

	it('does not show as withdrawn a guest list that the server adds back', async () => {
		granted = ['move'];
		withdrawn = ['guest_list'];
		await open();
		expect(screen.getByText('+ Liste des invités')).toBeVisible();
		expect(guestList().checked).toBe(true);
		expect(guestList().disabled).toBe(true);
	});
});

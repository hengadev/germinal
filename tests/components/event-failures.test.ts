/** The page of an Event when the server says nothing, fails, or no longer knows who is there. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ActionResult } from '$app/forms';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { accept, answerWith, received, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import AskPhoto from './AskPhoto.svelte';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const SESSION = 'Votre session est terminée. Connectez-vous dans un nouvel onglet, puis réessayez.';
const SILENCE = { type: 'error', error: { status: 500, message: 'Internal Error' } } as ActionResult;
const ENDED = { type: 'error', status: 401, error: { status: 401, message: 'Authentication required' } } as ActionResult;

const theo = { id: 'theo', firstName: 'Théo', lastName: 'Marchand', email: 'theo@example.com', phone: null, role: 'staff' };
const roles = [{ id: 'bar', name: 'Bar', permissions: ['tasks'] }, { id: 'door', name: 'Accueil', permissions: ['guest_list'] }];
const lists: Record<string, () => unknown> = {
	'/api/admin/staff': () => [theo],
	'/api/admin/staff-roles?assignable=1': () => roles,
	'/api/admin/events/dinner/tasks': () => ({ tasks: [], summary: { total: 0, pending: 0, inProgress: 0, done: 0 } }),
	'/api/admin/events/dinner/staff': () => [
		{ id: 'a1', userId: 'theo', user: theo, staffRole: roles[0], grantedPermissions: [], withdrawnPermissions: [], createdAt: '2027-01-01T10:00:00Z' },
	],
};
/** What the server answers in place of a list, or to what is sent. */
let instead: Record<string, () => Promise<Response>>;
const failed = async () => Response.json({ error: 'Failed to fetch' }, { status: 500 });
const signedOut = async () => Response.json({ message: 'Authentication required' }, { status: 401 });
const server = vi.fn<typeof fetch>();
const asked = () => server.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`);

beforeEach(() => {
	instead = {};
	received.length = 0;
	server.mockReset().mockImplementation(async (url, init) => {
		const key = init?.method ? `${init.method} ${url}` : String(url);
		return instead[key]?.() ?? Response.json(init?.method ? {} : (lists[key]?.() ?? []));
	});
	for (const asking of [update, refreshAll]) asking.mockClear();
	vi.stubGlobal('fetch', server);
	accept('Enregistré');
});
afterEach(() => {
	vi.unstubAllGlobals();
});

const event = (visibility: 'draft' | 'public') => ({
	event: { id: 'dinner', titleFr: 'Table d’hiver', visibility, timeZone: 'Europe/Paris', media: [], currency: 'EUR' },
	days: [],
	schedule: [],
	pricing: { menus: [], services: [], currency: 'EUR' },
	reservations: [],
	promoCodes: [],
	hasReservations: false,
	textMessages: false,
});
const PANELS = { Staff: 'team', Tâches: 'tasks', Brief: 'brief', Promotions: 'promotions' };
async function open(tab: keyof typeof PANELS, visibility: 'draft' | 'public' = 'public') {
	render(WithToasts, { component: EventPage, data: event(visibility), form: null });
	await fireEvent.click(screen.getByRole('tab', { name: new RegExp(`^${tab}`) }));
	const panel = document.getElementById(`panel-${PANELS[tab]}`)!;
	await waitFor(() => expect(panel).not.toHaveTextContent(/^Chargement|Chargement des/));
	return within(panel);
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

describe('a list that could not be read', () => {
	it.each([
		['Tâches', '/api/admin/events/dinner/tasks', 'Les tâches n’ont pas pu être chargées.', 'Aucune tâche créée pour cet événement pour le moment.'],
		['Staff', '/api/admin/events/dinner/staff', 'Le staff n’a pas pu être chargé.', '1 membre du staff assigné'],
		['Brief', '/api/admin/events/dinner/staff', 'Le staff n’a pas pu être chargé.', 'Pour le rôle : Bar'],
	] as const)('%s says so, counts nothing, and « Réessayer » reads it', async (tab, list, sentence, read) => {
		instead[list] = failed;
		const panel = await open(tab);
		expect(await panel.findByText(sentence)).toHaveAttribute('role', 'alert');
		expect(panel.queryByText(/Aucun|Assignez du staff|\d+ membre/)).toBeNull();
		expect(panel.queryByText('0')).toBeNull();
		expect(toastsShown()).toEqual([]);

		await fireEvent.click(panel.getByRole('button', { name: 'Réessayer' }));
		await waitFor(() => expect(panel.getByRole('button', { name: 'Réessayer' })).toBeEnabled());
		expect(panel.getByText(sentence)).toBeVisible();

		delete instead[list];
		await fireEvent.click(panel.getByRole('button', { name: 'Réessayer' }));
		await waitFor(() => expect(panel.queryByText(sentence)).toBeNull());
		expect(panel.getByText((_, element) => element?.textContent?.replace(/\s+/g, ' ').trim() === read, { selector: 'p, label' })).toBeVisible();
	});

	it('keeps the list on screen when it is read again without a word', async () => {
		const panel = await open('Staff');
		instead['/api/admin/events/dinner/staff'] = failed;
		await fireEvent(window, new Event('focus'));
		document.dispatchEvent(new Event('visibilitychange'));
		await waitFor(() => expect(panel.getByText('Théo Marchand')).toBeVisible());
		expect(panel.queryByText('Le staff n’a pas pu être chargé.')).toBeNull();
	});

	it('says that the roles could not be read, where one is chosen', async () => {
		instead['/api/admin/staff-roles?assignable=1'] = failed;
		const panel = await open('Staff');
		await press('Assigner du staff');
		expect(panel.getByText('Les rôles n’ont pas pu être chargés.')).toBeVisible();
	});
});

describe('what a task or the team sends', () => {
	it('« Créer la tâche » without an answer keeps the text, once, and says to look first', async () => {
		let lose!: (error: Error) => void;
		instead['POST /api/admin/tasks'] = () => new Promise((_, reject) => (lose = reject));
		const panel = await open('Tâches');
		await press('Ajouter une tâche');
		await type('Titre *', 'Couper le pain');
		await press('Créer la tâche');
		await fireEvent.click(panel.getByRole('button', { name: 'Création…' }));
		lose(new TypeError('Failed to fetch'));
		await waitFor(() => expect(panel.getByRole('alert')).toHaveTextContent('Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.'));
		expect(asked().filter((request) => request.startsWith('POST'))).toHaveLength(1);
		expect(screen.getByLabelText('Titre *')).toHaveValue('Couper le pain');
		expect(panel.getByRole('button', { name: 'Créer la tâche' })).toBeEnabled();
	});

	it('gives back the role of someone when the session has ended, and reads nothing again', async () => {
		instead['PATCH /api/admin/events/dinner/staff'] = signedOut;
		await open('Staff');
		const role = screen.getByLabelText<HTMLSelectElement>('Rôle de Théo Marchand');
		server.mockClear();
		await fireEvent.change(role, { target: { value: 'door' } });
		await waitFor(() => expect(toastsShown()).toEqual([expect.stringContaining(SESSION)]));
		await waitFor(() => expect(role).toHaveValue('bar'));
		expect(role).toBeEnabled();
		expect(asked()).toEqual(['PATCH /api/admin/events/dinner/staff']);
	});

	it('says a 500 in words for the reader, under the button that assigns', async () => {
		lists['/api/admin/staff'] = () => [theo, { ...theo, id: 'ines', firstName: 'Inès' }];
		instead['POST /api/admin/events/dinner/staff'] = failed;
		const panel = await open('Staff');
		await press('Assigner du staff');
		await fireEvent.change(screen.getByLabelText('Membre du staff'), { target: { value: 'ines' } });
		await fireEvent.change(screen.getByLabelText(/^Rôle$/), { target: { value: 'bar' } });
		await press('Assigner');
		await waitFor(() => expect(panel.getByRole('alert')).toHaveTextContent('L’opération n’a pas abouti. Rechargez la page pour voir si c’est fait.'));
		expect(screen.getByLabelText('Membre du staff')).toHaveValue('ines');
	});
});

describe('a promo code', () => {
	async function fill() {
		await open('Promotions');
		await press('Nouveau code');
		await type('Nom interne *', 'Ouverture');
		await type('Code *', 'HIVER');
		await type('Pourcentage (%) *', '20');
	}
	const create = () => screen.getByRole('dialog').querySelector('form')!;

	it('« Créer le code » pressed twice creates one, and the list is read again without a word of the page', async () => {
		let reply!: (answer: ActionResult) => void;
		answerWith(new Promise((resolve) => (reply = resolve)));
		await fill();
		await press('Créer le code');
		await press('Création…');
		await fireEvent.submit(create());
		expect(received.map((form) => form.get('code'))).toEqual(['HIVER']);

		reply({ type: 'success', status: 200, location: '/', data: { success: 'Code créé' } });
		await waitFor(() => expect(refreshAll).toHaveBeenCalledOnce());
		expect(toastsShown()).toEqual(['Code créé']);
		expect(update).not.toHaveBeenCalled();
	});

	it('without an answer, keeps the window and the text, and says to look first', async () => {
		answerWith(SILENCE);
		await fill();
		await press('Créer le code');
		await waitFor(() =>
			expect(within(screen.getByRole('dialog')).getByRole('alert')).toHaveTextContent('Pas de réponse du serveur. Rechargez la page pour voir si c’est fait.')
		);
		expect(screen.getByLabelText('Code *')).toHaveValue('HIVER');
		expect(refreshAll).not.toHaveBeenCalled();
	});
});

describe('a save of the editor once the session has ended', () => {
	const looked = () => new Promise((resolve) => setTimeout(resolve));
	async function write() {
		const title = document.querySelector<HTMLInputElement>('[name="titleFr"]')!;
		await fireEvent.focusIn(title);
		await fireEvent.input(title, { target: { value: 'Table de printemps' } });
		await looked();
		return title;
	}

	it('says it on a published Event, in the bar and in the toast, then saves with the same button', async () => {
		render(WithToasts, { component: EventPage, data: event('public'), form: null });
		const title = await write();
		answerWith(ENDED);
		const saveAll = async () => {
			await fireEvent.click(within(await screen.findByRole('region', { name: 'Modifications en attente' })).getByRole('button', { name: 'Enregistrer' }));
			await fireEvent.click(within(await screen.findByRole('dialog', { name: 'Enregistrer les modifications ?' })).getByRole('button', { name: 'Enregistrer' }));
		};
		await saveAll();
		await waitFor(() => expect(toastsShown()).toEqual([expect.stringContaining(`Non enregistré : « Essentiel ». ${SESSION}`)]));
		const bar = await screen.findByRole('region', { name: 'Modifications en attente' });
		expect(bar).toHaveTextContent(`« Essentiel » non enregistré : ${SESSION}`);
		expect(within(bar).getByRole('link', { name: 'Se connecter ↗' })).toHaveAttribute('target', '_blank');
		expect(refreshAll).not.toHaveBeenCalled();
		expect(title).toHaveValue('Table de printemps');

		accept('Enregistré');
		await saveAll();
		await waitFor(() => expect(refreshAll).toHaveBeenCalled());
		expect(received).toHaveLength(2);
	});

	it('says it on a draft, which saves itself', async () => {
		answerWith(ENDED);
		render(WithToasts, { component: EventPage, data: event('draft'), form: null });
		await fireEvent.focusOut(await write());
		await waitFor(() => expect(toastsShown()).toEqual([expect.stringContaining(SESSION)]), { timeout: 3000 });
		expect(refreshAll).not.toHaveBeenCalled();
	});
});

describe('a photo being deleted', () => {
	const inWindow = () => within(screen.getByRole('dialog', { name: 'Supprimer la photo' }));
	const answers = () => screen.getByRole('status').textContent;

	it('has its window say why it is still there, then goes', async () => {
		answerWith(SILENCE);
		render(WithToasts, { component: AskPhoto });
		await press('Retirer');
		await fireEvent.click(inWindow().getByRole('button', { name: 'Supprimer' }));
		await waitFor(() => expect(inWindow().getByRole('alert')).toHaveTextContent('Pas de réponse du serveur. Réessayez.'));
		expect(answers()).toBe('');

		accept('Supprimée');
		await fireEvent.click(inWindow().getByRole('button', { name: 'Supprimer' }));
		await waitFor(() => expect(answers()).toBe('true'));
		expect(received.map((form) => form.get('mediaId'))).toEqual(['photo-1', 'photo-1']);
		expect(toastsShown()).toEqual(['Photo supprimée']);
		expect(update).not.toHaveBeenCalled();
	});

	it('stays when the window is closed without a choice', async () => {
		render(WithToasts, { component: AskPhoto });
		await press('Retirer');
		await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		await waitFor(() => expect(answers()).toBe('false'));
		expect(received).toEqual([]);
	});
});

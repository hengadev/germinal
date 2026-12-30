import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import TellPerson from '../../src/routes/(admin)/admin/events/[id]/TellPerson.svelte';
import WithToasts from './WithToasts.svelte';
import { choose as chooseInMenu, menuName } from './row-menu.ts';
import { toastsShown } from './toasts.ts';

const theo = { id: 'theo', firstName: 'Théo', lastName: 'Marchand', email: 'theo@example.com', phone: '06 12 34 56 78', role: 'staff' };
const ines = { id: 'ines', firstName: 'Inès', lastName: 'Carvalho', email: 'ines@example.com', phone: null, role: 'staff' };
const omar = { id: 'omar', firstName: 'Omar', lastName: 'Diallo', email: 'omar@example.com', phone: '01 42 68 53 00', role: 'staff' };
type Person = Omit<typeof theo, 'phone'> & { phone: string | null };
const everyone: Person[] = [theo, ines, omar];

/** Seven hours before Tokyo, where the Event is: 17:00 there. */
const FIVE_PM_IN_TOKYO = '2027-03-20T08:00:00.000Z';
const task = (person: Person | null, dueDate: string | null = FIVE_PM_IN_TOKYO) => ({
	id: 'tables',
	title: 'Dresser les tables',
	description: null,
	assignedTo: person?.id ?? null,
	assignedToUser: person,
	dueDate,
	status: 'pending',
	priority: 'high',
});

const server = vi.fn<typeof fetch>();
let team: Person[];
let tasks: ReturnType<typeof task>[];
/** What was saved, as the server receives it. */
const saved = () =>
	server.mock.calls.flatMap(([url, init]) => (init?.method ? [[`${init.method} ${url}`, JSON.parse(String(init.body))]] : []));

beforeEach(() => {
	team = [];
	tasks = [];
	server.mockImplementation(async (url, init) => {
		const sent = init?.body ? JSON.parse(String(init.body)) : null;
		if (init?.method === 'POST' && String(url).endsWith('/staff')) team.push(everyone.find(({ id }) => id === sent.userId)!);
		if (init?.method) return Response.json({});
		if (url === '/api/admin/staff') return Response.json(everyone);
		if (url === '/api/admin/staff-roles?assignable=1') return Response.json([{ id: 'bar', name: 'Bar', permissions: ['tasks'] }]);
		if (url === '/api/admin/events/dinner/tasks') return Response.json({ tasks });
		if (url === '/api/admin/events/dinner/staff') {
			return Response.json(
				team.map((user) => ({
					id: `${user.id} at the dinner`,
					userId: user.id,
					user,
					staffRole: { id: 'bar', name: 'Bar', permissions: ['tasks'] },
					grantedPermissions: [],
					withdrawnPermissions: [],
					createdAt: '2027-01-01T10:00:00Z',
				}))
			);
		}
		return Response.json([]);
	});
	vi.stubGlobal('fetch', server);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

const editTask = async () => chooseInMenu(await screen.findByRole('button', { name: menuName('Dresser les tables') }), 'Modifier');
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const openTab = (name: 'Staff' | 'Tâches') => fireEvent.click(screen.getByRole('tab', { name }));
const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string | RegExp, value: string) => fireEvent.input(field(label), { target: { value } });

/** Chooses in a list what starts with these words, once it is there. */
async function choose(label: string | RegExp, words: string) {
	const list = screen.getByLabelText<HTMLSelectElement>(label);
	const option = await waitFor(() => {
		const found = [...list.options].find(({ text }) => text.startsWith(words));
		expect(found).toBeDefined();
		return found!;
	});
	await fireEvent.change(list, { target: { value: option.value } });
}
const chosen = (label: string | RegExp) => screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0].text;

/** The box that says who will be told, and how. */
const box = () => screen.queryByRole('checkbox', { name: /^Prévenir/ });
const boxSays = () => box()?.closest('label')?.textContent?.trim();
const alreadyTheirs = () => screen.queryByText(/^Aucun message/)?.textContent;

/** The editor of a dinner in Tokyo. The lists of its team and tasks have arrived. */
async function open(tab: 'Staff' | 'Tâches', textMessages = true) {
	const data = {
		event: { id: 'dinner', titleFr: 'Table d’hiver', visibility: 'public', timeZone: 'Asia/Tokyo', media: [] },
		days: [],
		schedule: [],
		pricing: { menus: [], services: [], currency: 'EUR' },
		reservations: [],
		promoCodes: [],
		hasReservations: false,
		textMessages,
	};
	render(WithToasts, { component: EventPage, data, form: null });
	await openTab(tab);
	await waitFor(() => expect(screen.queryByText(/^Chargement/)).toBeNull());
}

describe('the line that says who will be told', () => {
	it('has its place before anybody is picked: two rows on a phone, one on a wider screen', () => {
		const { container } = render(TellPerson, { person: undefined, textMessages: true, notify: true });
		expect(container).toHaveTextContent('');
		expect(container.firstElementChild).toHaveClass('min-h-10', 'sm:min-h-5');
	});
});

describe('« Staff » of an Event', () => {
	async function pick(person: Person) {
		await choose('Membre du Staff', `${person.firstName} ${person.lastName}`);
		await choose(/^Rôle$/, 'Bar');
	}

	it('marks who can no longer sign in, and nobody else', async () => {
		team = [theo, { ...omar, role: 'user' }];
		await open('Staff');
		const rowOf = ({ email }: Person) => screen.getByText(email).closest('tr')!;
		expect(rowOf(omar)).toHaveTextContent('Omar Diallo Compte désactivé');
		expect(rowOf(theo)).not.toHaveTextContent('Compte désactivé');
	});

	it('says before « Assigner » who will be told, and how', async () => {
		await open('Staff');
		await press('Ajouter du Staff');
		expect(box()).toBeNull();

		await pick(theo);
		expect(box()).toBeChecked();
		expect(boxSays()).toBe('Prévenir Théo Marchand par email et par SMS');
		await pick(ines);
		expect(boxSays()).toBe('Prévenir Inès Carvalho par email');
		// A landline receives no text.
		await pick(omar);
		expect(boxSays()).toBe('Prévenir Omar Diallo par email');
	});

	it('promises no text where texts are off', async () => {
		await open('Staff', false);
		await press('Ajouter du Staff');
		await pick(theo);
		expect(boxSays()).toBe('Prévenir Théo Marchand par email');
		await press('Ajouter');
		await waitFor(() => expect(toastsShown()).toEqual(['Un email est envoyé à Théo Marchand.']));
	});

	it('adds them, tells them, and says what has left', async () => {
		await open('Staff');
		await press('Ajouter du Staff');
		await pick(theo);
		await press('Ajouter');

		await waitFor(() => expect(toastsShown()).toEqual(['Un email et un SMS sont envoyés à Théo Marchand.']));
		expect(screen.getByRole('listitem', { name: 'Équipe mise à jour' })).toBeVisible();
		expect(saved()).toEqual([['POST /api/admin/events/dinner/staff', { userId: 'theo', staffRoleId: 'bar', notify: true }]]);
	});

	it('tells nobody once the box is unticked, that time only', async () => {
		await open('Staff');
		await press('Ajouter du Staff');
		await pick(theo);
		await fireEvent.click(box()!);
		await press('Ajouter');
		await waitFor(() => expect(toastsShown()).toEqual(['Aucun message n’est envoyé à Théo Marchand.']));
		expect(saved()).toEqual([['POST /api/admin/events/dinner/staff', { userId: 'theo', staffRoleId: 'bar', notify: false }]]);

		await press('Ajouter du Staff');
		await pick(ines);
		expect(box()).toBeChecked();
		await fireEvent.click(box()!);
		await press('Annuler');
		await press('Ajouter du Staff');
		await pick(ines);
		expect(box()).toBeChecked();
	});
});

describe('« Tâches » of an Event', () => {
	it('offers someone as soon as they are on the team', async () => {
		await open('Staff');
		await press('Ajouter du Staff');
		await choose('Membre du Staff', 'Théo Marchand');
		await choose(/^Rôle$/, 'Bar');
		await press('Ajouter');
		await openTab('Tâches');
		await press('Ajouter une tâche');

		await choose('Assigner à', 'Théo Marchand (theo@example.com)');
		expect(boxSays()).toBe('Prévenir Théo Marchand par email et par SMS');
	});

	it('gives a new task, with its deadline on the clock of the Event', async () => {
		team = [theo];
		await open('Tâches');
		await press('Ajouter une tâche');
		await type('Titre *', 'Couper le pain');
		expect(box()).toBeNull();
		await choose('Assigner à', 'Théo');
		await type('Date d\'échéance', '2027-03-20T17:00');
		await press('Créer la tâche');

		await waitFor(() => expect(toastsShown()).toEqual(['Un email et un SMS sont envoyés à Théo Marchand.']));
		expect(screen.getByRole('listitem', { name: 'Tâche créée' })).toBeVisible();
		expect(saved()).toEqual([
			['POST /api/admin/tasks', { eventId: 'dinner', assignedTo: 'theo', title: 'Couper le pain', description: null, dueDate: FIVE_PM_IN_TOKYO, priority: 'medium', notify: true }],
		]);
	});

	it('tells nobody of a new task once the box is unticked, that time only', async () => {
		team = [theo];
		await open('Tâches');
		await press('Ajouter une tâche');
		await type('Titre *', 'Couper le pain');
		await choose('Assigner à', 'Théo');
		await fireEvent.click(box()!);
		await press('Créer la tâche');
		await waitFor(() => expect(toastsShown()).toEqual(['Aucun message n’est envoyé à Théo Marchand.']));
		expect(saved()[0][1]).toMatchObject({ notify: false, dueDate: null });

		await press('Ajouter une tâche');
		await choose('Assigner à', 'Théo');
		expect(box()).toBeChecked();
	});

	it('says so when a new task is for nobody', async () => {
		await open('Tâches');
		await press('Ajouter une tâche');
		await type('Titre *', 'Couper le pain');
		await press('Créer la tâche');
		await waitFor(() => expect(toastsShown()).toEqual(['Elle n’est ajoutée à personne.']));
	});

	it('says the priority of a task in words, not in the code of the database', async () => {
		tasks = [{ ...task(theo), priority: 'low' }];
		await open('Tâches');
		const row = within(document.getElementById('panel-tasks')!);
		expect(row.getByText('Basse')).toBeVisible();
		expect(row.queryByText('low')).toBeNull();
	});

	it('names the person of a task, and gives its deadline on the clock of the Event', async () => {
		tasks = [task(theo)];
		await open('Tâches');
		const row = within(document.getElementById('panel-tasks')!);
		expect(row.getByText(/Théo Marchand/)).toBeVisible();
		expect(row.getByText(/20 mars.*17\sh\s00/)).toBeVisible();
	});

	it('keeps the buttons of a task in sight on a phone, with the reason of a failure', async () => {
		vi.stubGlobal('innerWidth', 390);
		team = [theo, ines];
		tasks = [task(theo)];
		await open('Tâches');
		await editTask();
		const drawer = await screen.findByRole('dialog', { name: 'Modifier la tâche' });
		const end = drawer.querySelector<HTMLElement>('[data-drawer-end]')!;
		expect(end.parentElement?.lastElementChild).toBe(end);
		const save = within(end).getByRole('button', { name: 'Enregistrer' });
		expect(within(end).getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
		// Above them: when it comes, they do not move.
		expect(within(end).getByRole('alert').compareDocumentPosition(save)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
	});

	describe.each([
		['the window', 1280],
		['the drawer of a phone', 390],
	])('in %s', (_where, width) => {
		beforeEach(() => {
			vi.stubGlobal('innerWidth', width);
			team = [theo, ines];
		});

		async function openTask() {
			await open('Tâches');
			await openAgain();
		}
		/** After a save, the window closes and the list loads again. */
		async function openAgain() {
			await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
			await editTask();
			await screen.findByRole('dialog');
		}
		const change = () => saved().at(-1);

		it('opens a task with its person and its deadline, and saves both as they were', async () => {
			tasks = [task(theo)];
			await openTask();
			expect(chosen('Assigner à')).toBe('Théo Marchand (theo@example.com)');
			expect(field('Date d\'échéance')).toHaveValue('2027-03-20T17:00');
			expect(alreadyTheirs()).toBe('Aucun message : Théo Marchand a déjà cette tâche.');
			expect(box()).toBeNull();

			await type('Titre *', 'Dresser douze tables');
			await press('Enregistrer');
			await waitFor(() => expect(toastsShown()).toEqual(['« Dresser douze tables »']));
			expect(screen.getByRole('listitem', { name: 'Tâche modifiée' })).toBeVisible();
			expect(change()).toEqual([
				'PUT /api/admin/tasks/tables',
				{ assignedTo: 'theo', title: 'Dresser douze tables', description: null, dueDate: FIVE_PM_IN_TOKYO, priority: 'high', status: 'pending', notify: true },
			]);
		});

		it('tells the next person, who did not have it', async () => {
			tasks = [task(theo)];
			await openTask();
			await choose('Assigner à', 'Inès');
			expect(box()).toBeChecked();
			expect(boxSays()).toBe('Prévenir Inès Carvalho par email');
			expect(alreadyTheirs()).toBeUndefined();

			await press('Enregistrer');
			await waitFor(() => expect(toastsShown()).toEqual(['Un email est envoyé à Inès Carvalho.']));
			expect(change()).toEqual(['PUT /api/admin/tasks/tables', expect.objectContaining({ assignedTo: 'ines', notify: true })]);
		});

		it('tells nobody once the box is unticked, that time only', async () => {
			tasks = [task(null)];
			await openTask();
			expect(box()).toBeNull();
			await choose('Assigner à', 'Théo');
			await fireEvent.click(box()!);
			await press('Enregistrer');
			await waitFor(() => expect(toastsShown()).toEqual(['Aucun message n’est envoyé à Théo Marchand.']));
			expect(change()).toEqual(['PUT /api/admin/tasks/tables', expect.objectContaining({ assignedTo: 'theo', notify: false })]);

			await openAgain();
			await choose('Assigner à', 'Théo');
			expect(box()).toBeChecked();
		});

		it('leaves a task without a deadline without one', async () => {
			tasks = [task(theo, null)];
			await openTask();
			expect(field('Date d\'échéance')).toHaveValue('');
			await press('Enregistrer');
			await waitFor(() => expect(change()).toEqual(['PUT /api/admin/tasks/tables', expect.objectContaining({ dueDate: null })]));
		});

		it('keeps a task with someone who left the team', async () => {
			tasks = [task(omar)];
			await openTask();
			expect(chosen('Assigner à')).toBe('Omar Diallo (n’est plus dans l’équipe)');
			expect(alreadyTheirs()).toBe('Aucun message : Omar Diallo a déjà cette tâche.');
			await press('Enregistrer');
			await waitFor(() => expect(change()).toEqual(['PUT /api/admin/tasks/tables', expect.objectContaining({ assignedTo: 'omar' })]));
		});
	});
});

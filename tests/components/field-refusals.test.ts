/**
 * The answer is where the mistake is: under the field, with the cursor on it, and before
 * anything leaves where the form can know.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PromoCodes from '../../src/routes/(admin)/admin/events/[id]/PromoCodes.svelte';
import Tasks from '../../src/routes/(admin)/admin/events/[id]/Tasks.svelte';
import NewInvitation from '../../src/routes/(admin)/admin/reservations/new/+page.svelte';
import NewTalent from '../../src/routes/(admin)/admin/talents/new/+page.svelte';
import Categories from '../../src/lib/components/admin/TalentCategoriesTab.svelte';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import { answerWith, received } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

const WANTED = 'Le titre de la tâche est requis';
const CODE = 'Lettres sans accent, chiffres et tirets, sans espace.';
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
const type = (label: string | RegExp, value: string) => fireEvent.input(field(label), { target: { value } });
const refusal = (error: string, name: string) =>
	answerWith({ type: 'failure', status: 400, location: '/', data: { error, field: name } });

beforeEach(() => {
	received.length = 0;
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('a task without a title', () => {
	const task = { id: 't1', title: 'Dresser', description: null, assignedTo: null, assignedToUser: null, dueDate: null, status: 'pending', priority: 'low' };
	const server = vi.fn<typeof fetch>();
	const sent = () => server.mock.calls.filter(([, init]) => init?.method);

	async function open(width = 1280) {
		window.innerWidth = width;
		server.mockReset();
		server.mockImplementation(async (_url, init) => Response.json(init?.method ? {} : { tasks: [task] }));
		vi.stubGlobal('fetch', server);
		render(WithToasts, { component: Tasks, data: { event: { id: 'dinner', timeZone: 'Europe/Paris' }, textMessages: false }, eventStaff: [] });
		await screen.findAllByText('Dresser');
	}
	/** The browser refuses the form: it asks the field for its words, and goes there. */
	function refused(input: HTMLInputElement) {
		expect(input.form).not.toBeNull();
		expect(input).toBeRequired();
		expect(input.validity.valid).toBe(false);
		expect(sent()).toEqual([]);
		expect(toastsShown()).toEqual([]);
	}

	it.each(['', '   '])('is not created with « %s », which the browser says in French', async (title) => {
		await open();
		await press('Ajouter une tâche');
		await type('Titre *', title);
		await press('Créer la tâche');

		refused(field('Titre *'));
		if (title) expect(field('Titre *').validationMessage).toBe(WANTED);
		await type('Titre *', 'Couper le pain');
		expect(field('Titre *').validationMessage).toBe('');
		await press('Créer la tâche');
		await waitFor(() => expect(sent()).toHaveLength(1));
	});

	it.each([
		['in the window of a computer', 1280],
		['on a phone', 390],
	])('is not saved %s', async (_where, width) => {
		await open(width);
		await fireEvent.click(screen.getAllByTitle('Modifier la tâche')[0]);
		await type('Titre *', '  ');
		await press('Enregistrer');

		refused(field('Titre *'));
		expect(field('Titre *').validationMessage).toBe(WANTED);
	});

	it('refused by the server, is said under « Titre », with the cursor there', async () => {
		await open();
		server.mockImplementation(async (_url, init) =>
			init?.method ? Response.json({ error: 'Event ID and title are required', field: 'title' }, { status: 400 }) : Response.json({ tasks: [] }),
		);
		await press('Ajouter une tâche');
		await type('Titre *', 'Couper le pain');
		await press('Créer la tâche');

		await waitFor(() => expect(field('Titre *')).toHaveFocus());
		expect(field('Titre *')).toBeInvalid();
		expect(field('Titre *')).toHaveAccessibleDescription('Event ID and title are required');
		expect(field('Titre *')).toHaveValue('Couper le pain');
	});
});

describe('a promo code', () => {
	async function open() {
		render(WithToasts, { component: PromoCodes, data: { event: { id: 'dinner', timeZone: 'Europe/Paris', currency: 'EUR' }, promoCodes: [] } });
		await press('Nouveau code');
		await type(/^Nom interne/, 'Noël');
		await type(/^Pourcentage \(%\)/, '10');
	}

	it.each(['noël10', 'NOEL 10'])('« %s » is refused before leaving, under the field, with the cursor there', async (code) => {
		await open();
		await type(/^Code \*/, code);
		await press('Créer le code');

		expect(received).toEqual([]);
		await waitFor(() => expect(field(/^Code \*/)).toHaveFocus());
		expect(field(/^Code \*/)).toHaveAttribute('aria-invalid', 'true');
		expect(field(/^Code \*/)).toHaveAccessibleDescription(CODE);
		expect(field(/^Code \*/)).toHaveValue(code.toUpperCase());

		await type(/^Code \*/, 'NOEL10');
		expect(field(/^Code \*/)).not.toHaveAttribute('aria-invalid');
		expect(screen.queryByText(CODE)).toBeNull();
		expect(field(/^Code \*/)).toHaveAccessibleDescription('Lettres, chiffres, tirets et underscores uniquement');
	});

	it('refused by the server, is said under the field it names', async () => {
		refusal('Promotion code "NOEL10" already exists', 'code');
		await open();
		await type(/^Code \*/, 'noel10');
		await press('Créer le code');

		expect(received.map((form) => form.get('code'))).toEqual(['NOEL10']);
		await waitFor(() => expect(field(/^Code \*/)).toHaveFocus());
		expect(field(/^Code \*/)).toHaveAccessibleDescription('Promotion code "NOEL10" already exists');
	});
});

describe('a role', () => {
	it('with a name already taken, is told under « Nom », each time', async () => {
		refusal('Un rôle nommé « Bar » existe déjà', 'name');
		render(WithToasts, { component: RolesTab, roles: [], form: null });
		await press('Nouveau rôle');
		await type('Nom', 'Bar');
		for (const _try of [1, 2]) {
			field('Nom').blur();
			await press('Créer');
			await waitFor(() => expect(field('Nom')).toHaveFocus());
			expect(field('Nom')).toHaveAccessibleDescription('Un rôle nommé « Bar » existe déjà');
		}
		expect(received).toHaveLength(2);
	});
});

describe('a category', () => {
	it('with a slug already taken, is told under « Slug »', async () => {
		refusal('Le slug est peut-être déjà utilisé', 'slug');
		render(WithToasts, { component: Categories, categories: [], isMobile: false, createDialogOpen: true });
		await type('Nom', 'Arts');
		const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Créer la Catégorie' });
		button.form!.noValidate = true;
		await fireEvent.click(button);

		await waitFor(() => expect(field('Slug')).toHaveFocus());
		expect(field('Slug')).toHaveAttribute('aria-invalid', 'true');
		expect(field('Slug')).toHaveAccessibleDescription('Le slug est peut-être déjà utilisé');
	});

	it('with a slug that an address cannot hold, is refused by the browser', async () => {
		render(WithToasts, { component: Categories, categories: [], isMobile: false, createDialogOpen: true });
		const slug = () => (field('Slug') as HTMLInputElement).validity.patternMismatch;
		await type('Slug', 'Arts visuels');
		expect(slug()).toBe(true);
		await type('Slug', 'arts-visuels-2');
		expect(slug()).toBe(false);
	});
});

describe('a talent and an invitation', () => {
	it('a talent refused for one field says it there, with the cursor on it', async () => {
		refusal('Les liens doivent être des URL absolues en http(s)', 'website');
		render(WithToasts, { component: NewTalent, data: { categories: [], englishAuto: true }, form: null });
		await type('Site web', 'ftp://ada.example');
		const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Ajouter le Talent' });
		// What the browser would ask to fill first is not what is looked at here.
		button.form!.noValidate = true;
		await fireEvent.click(button);

		await waitFor(() => expect(field('Site web')).toHaveFocus());
		expect(field('Site web')).toHaveAttribute('aria-invalid', 'true');
		expect(field('Site web')).toHaveAccessibleDescription('Les liens doivent être des URL absolues en http(s)');
		expect(field('Site web')).toHaveValue('ftp://ada.example');
	});

	it('an invitation refused for its address says it under the address', async () => {
		refusal('Il faut un email valide pour envoyer le billet.', 'email');
		render(WithToasts, { component: NewInvitation, data: { sessions: [{ id: 's1', label: 'Dîner', availableCapacity: 4, priceAmount: null, currency: 'EUR' }], textMessages: false } });
		const email = field(/^Email de l'invité/);
		await type(/^Email de l'invité/, 'ana');
		const button = screen.getByRole<HTMLButtonElement>('button', { name: /Créer l'invitation/ });
		button.form!.noValidate = true;
		await fireEvent.click(button);

		await waitFor(() => expect(email).toHaveFocus());
		expect(email).toHaveAttribute('aria-invalid', 'true');
		expect(email).toHaveAccessibleDescription(/Il faut un email valide pour envoyer le billet\./);
		await type(/^Email de l'invité/, 'ana@example.com');
		expect(email).toHaveAttribute('aria-describedby', 'email-refusal');
		expect(email).not.toHaveAttribute('aria-invalid');
	});
});

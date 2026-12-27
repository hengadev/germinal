/** Leaving a page with unsaved text asks first: a client, a request, a talent. */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ClientPage from '../../src/routes/(admin)/admin/clients/[key]/+page.svelte';
import RequestPage from '../../src/routes/(admin)/admin/demandes/[id]/+page.svelte';
import TalentPage from '../../src/routes/(admin)/admin/talents/[id]/+page.svelte';
import { tick } from 'svelte';
import { answerWith, received, update } from './app-forms.ts';
import { goto, leaveFor } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';

/** As much of each page's data as it reads, without what the layout adds. */
const client = (note: string | null, tags: string[] = []) => ({
	guest: {
		name: 'Greta Olsen',
		email: 'greta@example.com',
		tags,
		notes: note === null ? null : { note, tags, updatedAt: '2027-01-02T10:00:00Z', updatedByEmail: null },
		reservations: [],
		visits: 0,
		guestsArrived: 0,
		noShows: 0,
		amounts: [],
		newsletter: { subscribed: false, since: null },
		upcoming: 0,
		lastVisit: null,
	},
	tagSuggestions: ['Habitué'],
}) as never;
const request = (adminNote: string | null = null, status = 'new') => ({
	demande: {
		id: 'd1',
		name: 'Marc Petit',
		email: 'marc@example.com',
		inquiryType: 'private_event',
		message: 'Un gala.',
		createdAt: new Date('2027-01-02T10:00:00Z'),
		status,
		adminNote,
	},
	linkedEvent: null,
}) as never;

const QUESTION = 'Quitter sans enregistrer ?';
const question = () => screen.queryByRole('dialog', { name: QUESTION });
const note = () => screen.getByLabelText<HTMLTextAreaElement>('Note privée');
const write = (value: string) => fireEvent.input(note(), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const saidSaved = () => screen.queryByText('Enregistré');
/** Leaves, and lets the question be drawn. */
async function leave(path: string, type?: 'link' | 'popstate' | 'leave') {
	const left = leaveFor(path, type);
	await tick();
	return left;
}

beforeEach(() => {
	received.length = 0;
	update.mockClear();
	answerWith({ type: 'success', location: '/', status: 200, data: { success: true } });
});
afterEach(() => {
	vi.restoreAllMocks();
});

describe.each([
	['a client', () => render(ClientPage, { data: client('Ancienne note'), form: null })],
	['a request', () => render(RequestPage, { data: request('Ancienne note'), form: null })],
])('the note of %s', (_, open) => {
	it('asks before a changed note is left by a link, with the words of the event editor', async () => {
		open();
		await write('Devis signé, acompte reçu');

		expect(await leave('/admin/events')).toBe(false);
		expect(question()).toBeVisible();
		await press('Rester');
		expect(question()).toBeNull();
		expect(note()).toHaveValue('Devis signé, acompte reçu');

		expect(await leave('/admin/events')).toBe(false);
		await press('Quitter');
		expect(goto).toHaveBeenLastCalledWith(new URL('/admin/events', location.href));
	});

	it('asks before Back, then goes back', async () => {
		const back = vi.spyOn(history, 'go').mockImplementation(() => {});
		open();
		await write('Devis signé');

		expect(await leave('/admin/demandes', 'popstate')).toBe(false);
		await press('Quitter');
		expect(back).toHaveBeenCalledWith(-1);
		expect(await leave('/admin/demandes', 'popstate')).toBe(true);
	});

	it('leaves the browser to ask when the tab is closed or reloaded', async () => {
		open();
		await write('Devis signé');

		expect(await leave('/', 'leave')).toBe(false);
		expect(question()).toBeNull();
	});

	it('asks nothing of a note left as it was, or put back', async () => {
		open();
		expect(await leave('/admin/events')).toBe(true);

		await write('Autre chose');
		await write('Ancienne note');
		expect(await leave('/admin/events')).toBe(true);
		expect(await leave('/', 'leave')).toBe(true);
	});

	it('says « Enregistré » after a save, until the next key, and asks nothing', async () => {
		open();
		await write('Devis signé\n');
		await press('Enregistrer');

		await waitFor(() => expect(saidSaved()).toBeVisible());
		expect(await leave('/admin/events')).toBe(true);

		await fireEvent.keyDown(note(), { key: 'a' });
		expect(saidSaved()).toBeNull();
	});

	it('asks still after a save that was refused', async () => {
		answerWith({ type: 'failure', location: '/', status: 400, data: { error: 'Refusé' } });
		open();
		await write('Devis signé');
		await press('Enregistrer');

		await waitFor(() => expect(update).toHaveBeenCalled());
		expect(saidSaved()).toBeNull();
		expect(await leave('/admin/events')).toBe(false);
	});

	it('keeps the page and asks still after a save without an answer', async () => {
		answerWith({ type: 'error', error: { status: 500, message: 'Failed to fetch' } });
		open();
		await write('Devis signé');
		await press('Enregistrer');

		await waitFor(() => expect(screen.getByText('Pas de réseau. Réessayez dans un instant.')).toBeVisible());
		expect(update).not.toHaveBeenCalled();
		expect(note()).toHaveValue('Devis signé');
		expect(await leave('/admin/events')).toBe(false);
	});
});

describe('the address of the person who wrote', () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it('opens the mail app without a question: the page is not left', async () => {
		vi.useFakeTimers();
		render(RequestPage, { data: request(), form: null });
		await write('Devis signé');
		const address = screen.getByRole('link', { name: 'marc@example.com' });
		address.addEventListener('click', (event) => event.preventDefault());

		await fireEvent.click(address);
		expect(await leave('/', 'leave')).toBe(true);
		vi.advanceTimersByTime(1000);
		expect(await leave('/', 'leave')).toBe(false);
	});
});

describe('the two copies of a page', () => {
	it('asks once, from the copy on screen, about what was typed in the other', async () => {
		const put = document.createElement('div');
		put.style.display = 'none';
		document.body.append(put);
		const data = client('Ancienne note');
		render(ClientPage, { target: put, props: { data, form: null } });
		await fireEvent.input(put.querySelector('textarea')!, { target: { value: 'Tapée avant d’élargir' } });
		const seen = render(ClientPage, { data, form: null });

		expect(await leave('/admin/events')).toBe(false);
		const asked = screen.getAllByRole('dialog', { name: QUESTION, hidden: true }).filter((dialog) => dialog.getAttribute('aria-hidden') === 'false');
		expect(asked).toHaveLength(1);
		expect(seen.container).toContainElement(asked[0]);

		// The move asked for is made: neither copy stops it on its way.
		let through: boolean | undefined;
		goto.mockImplementationOnce(async () => {
			through = leaveFor('/admin/events');
		});
		await fireEvent.click(within(asked[0]).getByRole('button', { name: 'Quitter' }));
		expect(through).toBe(true);
		put.remove();
	});
});

describe('the tags of a client', () => {
	it('asks after a suggestion is added', async () => {
		render(ClientPage, { data: client('Note', ['VIP']), form: null });
		await press('+ Habitué');
		expect(await leave('/admin/events')).toBe(false);
	});

	it('shows them as the server stored them, and asks nothing', async () => {
		const { rerender } = render(ClientPage, { data: client('Note'), form: null });
		const tags = screen.getByLabelText<HTMLInputElement>(/^Tags/);
		await fireEvent.input(tags, { target: { value: 'VIP,   Habitué,' } });
		update.mockImplementationOnce(async () => rerender({ data: client('Note', ['VIP', 'Habitué']) }));
		await press('Enregistrer');

		await waitFor(() => expect(tags).toHaveValue('VIP, Habitué'));
		expect(await leave('/admin/events')).toBe(true);
	});
});

describe('« Créer l’événement »', () => {
	const create = async () => {
		await press('Créer l’événement');
		await press('Tout en ligne');
	};

	it('sends the note and the status with it, and leaves without a question', async () => {
		answerWith({ type: 'redirect', status: 303, location: '/admin/events/e1' });
		let kept: boolean | undefined;
		update.mockImplementationOnce(async () => {
			kept = !leaveFor('/admin/events/e1');
		});
		render(RequestPage, { data: request(), form: null });
		await write('Devis signé, acompte reçu');
		await fireEvent.change(screen.getByLabelText('Statut'), { target: { value: 'quote_sent' } });
		await create();

		await waitFor(() => expect(kept).toBe(false));
		expect(received[0].get('adminNote')).toBe('Devis signé, acompte reçu');
		expect(received[0].get('status')).toBe('quote_sent');
	});

	it('keeps the text when the save is refused, and says why', async () => {
		answerWith({ type: 'failure', location: '/', status: 400, data: { createError: 'Impossible d’enregistrer la demande : l’événement n’est pas créé.' } });
		const { rerender } = render(RequestPage, { data: request(), form: null });
		await write('Devis signé');
		update.mockImplementationOnce(async () => rerender({ form: { createError: 'Impossible d’enregistrer la demande : l’événement n’est pas créé.' } as never }));
		await create();

		await waitFor(() => expect(screen.getByText(/l’événement n’est pas créé/)).toBeVisible());
		expect(note()).toHaveValue('Devis signé');
		expect(await leave('/admin/events')).toBe(false);
	});
});

describe('the page of a talent', () => {
	const talent = {
		id: 't1',
		firstName: 'Sarah',
		lastName: 'Johnson',
		roleFr: 'Chanteuse',
		roleEn: 'Singer',
		bioFr: 'Une ligne.\r\nUne autre.',
		bioEn: 'A line.',
		socialLinks: {},
		published: true,
		categoryId: null,
		profileMedia: null,
	};
	const open = () => render(WithToasts, { component: TalentPage as never, data: { talent, categories: [], englishAuto: true }, form: null });
	const bio = () => screen.getByLabelText<HTMLTextAreaElement>(/^Bio \*/);

	it('asks before a changed biography is left, by a link or with the tab', async () => {
		open();
		await fireEvent.input(bio(), { target: { value: 'Une autre biographie.' } });

		expect(await leave('/', 'leave')).toBe(false);
		expect(question()).toBeNull();
		expect(await leave('/admin/bilan')).toBe(false);
		expect(question()).toBeVisible();
	});

	it('asks nothing of a biography put back as it was', async () => {
		open();
		await fireEvent.input(bio(), { target: { value: 'Autre' } });
		// A textarea gives back its own ends of line.
		await fireEvent.input(bio(), { target: { value: 'Une ligne.\nUne autre.' } });
		await fireEvent.click(screen.getAllByRole('button', { name: '+ Ajouter une Spécialisation' })[0]);
		expect(await leave('/admin/bilan')).toBe(true);
	});

	it('asks nothing once saved, and still asks after a refusal', async () => {
		open();
		await fireEvent.input(bio(), { target: { value: 'Nouvelle biographie.' } });
		answerWith({ type: 'failure', location: '/', status: 400, data: { error: 'Non' } });
		await press('Mettre à jour le Talent');
		await waitFor(() => expect(screen.getByRole('listitem', { name: 'Erreur' })).toBeInTheDocument());
		expect(await leave('/admin/bilan')).toBe(false);
		await press('Rester');

		answerWith({ type: 'success', location: '/', status: 200, data: {} });
		await press('Mettre à jour le Talent');
		await waitFor(() => expect(goto).toHaveBeenLastCalledWith('/admin/team'));
		expect(await leave('/admin/team')).toBe(true);
	});
});

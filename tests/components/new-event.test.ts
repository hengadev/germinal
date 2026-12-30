/**
 * « Nouvel événement » asks how the guests pay, and the answer creates the Event:
 * the same window on the list of Events, on the first page of the admin and on a
 * request.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ActionResult } from '$app/forms';
import Dashboard from '../../src/routes/(admin)/admin/+page.svelte';
import RequestPage from '../../src/routes/(admin)/admin/demandes/[id]/+page.svelte';
import EventList from '../../src/routes/(admin)/admin/events/+page.svelte';
import { answerWith, received, update } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

const dashboard = () =>
	render(Dashboard, {
		data: {
			moneyAlerts: { total: 0, byKind: [] },
			recentBookings: [],
			upcomingSessions: [],
			stats: { pendingReservationsCount: 0, bookedThisWeek: [], paidOnlineThisWeek: [], ticketsThisWeek: 0, upcomingSessionsCount: 0 },
		} as never,
	});
const eventList = () =>
	render(WithToasts, {
		component: EventList as never,
		data: { events: [], servedKinds: {}, completeness: {}, filter: 'all', sort: 'recent' },
		form: null,
	});
const requestPage = () =>
	render(RequestPage, {
		data: {
			demande: { id: 'd1', name: 'Marc Petit', email: 'marc@example.com', inquiryType: 'private_event', message: 'Un gala.', createdAt: new Date('2027-01-02T10:00:00Z'), status: 'new', adminNote: null },
			linkedEvent: null,
		} as never,
		form: null,
	});

const DOORS = [
	['the list of Events', eventList, 'Nouvel événement', '/admin/events?/createEvent'],
	['the first page of the admin', dashboard, 'Nouvel événement', '/admin/events?/createEvent'],
	['a request', requestPage, 'Créer l’événement', '?/createEvent'],
] as const;

const dialog = () => screen.queryByRole('dialog', { name: 'Nouvel événement' });
const answer = (name: string) => within(dialog()!).getByRole('button', { name });
const sent = () => received.map((form) => form.get('payment'));

beforeEach(() => {
	received.length = 0;
	update.mockClear();
	answerWith({ type: 'redirect', status: 303, location: '/admin/events/e1' });
});
afterEach(cleanup);

describe.each(DOORS)('the window opened from %s', (_door, draw, opener, action) => {
	const open = async () => {
		draw();
		await fireEvent.click(screen.getByRole('button', { name: opener }));
	};

	it('asks how the guests pay, with three answers in this order, each explained', async () => {
		await open();
		expect(dialog()).toHaveAccessibleDescription('Comment vos clients paient-ils ? L’événement est créé pour cela.');
		const buttons = within(dialog()!).getAllByRole('button');
		const past = action === '?/createEvent' ? [] : ['past'];
		expect(buttons.map((button) => button.getAttribute('value'))).toEqual(['online', 'deposit', 'on_site', ...past, null]);
		expect(answer('Tout en ligne')).toHaveAccessibleDescription('Ils paient tout en réservant. Rien à régler sur place.');
		expect(answer('Un acompte en ligne, le reste sur place')).toHaveAccessibleDescription(/^L’acompte se fixe dans l’événement\s: 30\s% au départ\.$/);
		expect(answer('Tout sur place')).toHaveAccessibleDescription('Ils réservent sans payer.');
		expect(sent()).toEqual([]);
	});

	it.each([
		['Tout en ligne', 'online'],
		['Un acompte en ligne, le reste sur place', 'deposit'],
		['Tout sur place', 'on_site'],
	])('one click on « %s » creates the Event', async (name, payment) => {
		await open();
		await fireEvent.click(answer(name));
		await waitFor(() => expect(sent()).toEqual([payment]));
	});

	it('sends the answer to the action that creates', async () => {
		await open();
		const button = answer('Tout en ligne') as HTMLButtonElement;
		expect(button.getAttribute('formaction') ?? button.form!.getAttribute('action')).toBe(action);
		expect(button.form!.method).toBe('post');
	});

	it('a double click creates one Event', async () => {
		answerWith(new Promise(() => {}));
		await open();
		const button = answer('Tout sur place');
		await fireEvent.click(button);
		await fireEvent.click(button);
		await fireEvent.click(answer('Tout en ligne'));
		expect(sent()).toEqual(['on_site']);
	});

	it('« Annuler », Escape or a click beside creates nothing', async () => {
		await open();
		await fireEvent.click(answer('Annuler'));
		expect(dialog()).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: opener }));
		await fireEvent.keyDown(dialog()!, { key: 'Escape' });
		expect(dialog()).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: opener }));
		await fireEvent.click(dialog()!.previousElementSibling!);
		expect(dialog()).toBeNull();
		expect(sent()).toEqual([]);
	});
});

describe('an Event that is over', () => {
	it.each(DOORS.slice(0, 2))('on %s: has its own answer, and a double click creates one Event', async (_door, draw, opener) => {
		answerWith(new Promise(() => {}));
		draw();
		await fireEvent.click(screen.getByRole('button', { name: opener }));
		const button = answer('Il a déjà eu lieu');
		expect(button).toHaveAccessibleDescription(/^Pour le Portfolio\s: ses dates, ses photos, son récap\. Rien à payer\.$/);
		await fireEvent.click(button);
		await fireEvent.click(button);
		expect(sent()).toEqual(['past']);
	});

	it('is not offered on a request, which is for an Event to come', async () => {
		requestPage();
		await fireEvent.click(screen.getByRole('button', { name: 'Créer l’événement' }));
		expect(within(dialog()!).queryByRole('button', { name: 'Il a déjà eu lieu' })).toBeNull();
	});
});

describe('when no Event is made', () => {
	it.each(DOORS.slice(0, 2))('on %s: says why in the window, and can be asked again', async (_door, draw, opener) => {
		answerWith({ type: 'failure', status: 500, location: '/', data: { error: 'La création de l’événement a échoué.' } });
		draw();
		await fireEvent.click(screen.getByRole('button', { name: opener }));
		await fireEvent.click(answer('Tout en ligne'));
		await waitFor(() => expect(within(dialog()!).getByRole('alert')).toHaveTextContent('La création de l’événement a échoué.'));

		answerWith({ type: 'error', error: new Error('Failed to fetch') } as never);
		await fireEvent.click(answer('Tout en ligne'));
		await waitFor(() => expect(within(dialog()!).getByRole('alert')).toHaveTextContent(/Pas de réseau/));
		expect(update).not.toHaveBeenCalled();
		expect(sent()).toEqual(['online', 'online']);
	});

	it('on a request: the answer to « Enregistrer » leaves alone a window opened since', async () => {
		let reply!: (answer: ActionResult) => void;
		answerWith(new Promise((resolve) => (reply = resolve)));
		requestPage();
		await fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
		await fireEvent.click(screen.getByRole('button', { name: 'Créer l’événement' }));
		reply({ type: 'success', status: 200, location: '/' });
		await waitFor(() => expect(update).toHaveBeenCalled());
		expect(answer('Tout en ligne')).toBeVisible();
	});

	it('on a request: closes the window on what the page says, the note still there', async () => {
		answerWith({ type: 'failure', status: 400, location: '/', data: { createError: 'Impossible de créer l’événement.' } });
		requestPage();
		await fireEvent.input(screen.getByLabelText('Note privée'), { target: { value: 'Devis signé' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Créer l’événement' }));
		await fireEvent.click(answer('Tout en ligne'));

		await waitFor(() => expect(dialog()).toBeNull());
		expect(screen.getByLabelText('Note privée')).toHaveValue('Devis signé');
		expect(received[0].get('adminNote')).toBe('Devis signé');
		// A second try is not taken for a double click.
		await fireEvent.click(screen.getByRole('button', { name: 'Créer l’événement' }));
		await fireEvent.click(answer('Tout sur place'));
		await waitFor(() => expect(sent()).toEqual(['online', 'on_site']));
	});
});

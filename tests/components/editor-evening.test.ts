import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { accept, received } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';

// 25 December, 18 h 40 in Paris.
const CLOSED_AT = '2026-12-25T17:40:00Z';

const seating = (closedBy?: string | null) => ({
	id: 's1',
	start: '19:00',
	end: '21:00',
	titleEn: null,
	titleFr: null,
	descriptionEn: null,
	descriptionFr: null,
	totalCapacity: null as number | null,
	availableCapacity: null as number | null,
	heldSeats: 0,
	capacityOverridden: false,
	published: true,
	allowWaitlist: false,
	badgeType: 'none',
	reservationCount: 0,
	bookingsClosedAt: closedBy === undefined ? null : CLOSED_AT,
	bookingsClosedByName: closedBy ?? null,
	ended: false,
});

const page = (dates: string[], closedBy?: string | null, venueCapacity: number | null = null) => ({
	event: { id: 'e1', titleFr: 'Table d’hiver', visibility: 'draft', timeZone: 'Europe/Paris', media: [] },
	venueCapacity,
	days: dates.map((date) => ({ date, kinds: ['dinner'] })),
	schedule: dates.map((date, i) => ({
		serviceId: `v${i + 1}`,
		date,
		kind: 'dinner',
		defaultDurationMinutes: 120,
		seatings: [{ ...seating(closedBy), id: `s${i + 1}` }],
	})),
	pricing: { menus: [], services: [], currency: 'EUR' },
	reservations: [],
	sessions: [],
	promoCodes: [],
	hasReservations: false,
});

function open(data: ReturnType<typeof page>) {
	const { rerender } = render(WithToasts, { component: EventPage, data, form: null });
	return (next: ReturnType<typeof page>) => rerender({ data: next });
}

const tab = () => within(document.getElementById('panel-dates-seances')!);
const button = (name: string | RegExp) => tab().getByRole('button', { name, hidden: true });
const noButton = (name: string | RegExp) => tab().queryByRole('button', { name, hidden: true });
const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
const days = (): { date: string; kinds: string[] }[] => JSON.parse(field('days').value);
const dinner = () => fireEvent.click(tab().getByRole('tab', { name: /^Dîner/, hidden: true }));
const hint = 'Pour fermer une séance, touchez son jour sur le calendrier.';
const sentence = /Fermée aux réservations par Camille Roussel, le 25\sdéc\. à 18\sh\s40/;

beforeEach(() => {
	received.length = 0;
	vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
	// The month shown for an Event without a date.
	vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-01T12:00:00Z') });
});

describe('a time closed to bookings', () => {
	it('is said, reopened, then closed again, without touching what is typed', async () => {
		const reread = open(page(['2099-12-26'], 'Camille Roussel'));
		await dinner();
		expect(tab().getByText(sentence)).toBeInTheDocument();
		expect(tab().getByText('Mais les réservations sont fermées.')).toBeInTheDocument();

		await fireEvent.input(document.getElementById('venue-capacity')!, { target: { value: '40' } });
		received.length = 0;
		accept('Le dîner de 19 h 00 est rouvert aux réservations.');
		refreshAll.mockImplementationOnce(async () => void (await reread(page(['2099-12-26']))));
		await fireEvent.click(button('Rouvrir'));
		expect(await screen.findByText('Le dîner de 19 h 00 est rouvert aux réservations.')).toBeInTheDocument();
		await waitFor(() => expect(button('Fermer aux réservations')).toBeInTheDocument());
		expect(received.map((form) => [...form])).toContainEqual([['seatingId', 's1']]);
		expect(tab().queryByText(sentence)).not.toBeInTheDocument();
		expect(tab().queryByText('Mais les réservations sont fermées.')).not.toBeInTheDocument();
		expect(document.getElementById('venue-capacity')).toHaveValue(40);

		accept('Le site ne prend plus de réservation pour cette séance.');
		refreshAll.mockImplementationOnce(async () => void (await reread(page(['2099-12-26'], null))));
		await fireEvent.click(button('Fermer aux réservations'));
		expect(await screen.findByText('Le site ne prend plus de réservation pour cette séance.')).toBeInTheDocument();
		await waitFor(() => expect(tab().getByText(/Fermée aux réservations par l’équipe, le 25\sdéc\./)).toBeInTheDocument());
		expect(document.getElementById('venue-capacity')).toHaveValue(40);
	});

	it('is reopened alone on an Event online, while a change waits to be saved', async () => {
		const data = page(['2099-12-26'], 'Camille Roussel');
		data.event.visibility = 'public';
		open(data);
		await dinner();
		const capacity = document.getElementById('venue-capacity')!;
		await fireEvent.focusIn(capacity);
		await fireEvent.input(capacity, { target: { value: '40' } });
		expect(await screen.findAllByText(/non enregistrées/)).not.toHaveLength(0);
		received.length = 0;
		accept('Le dîner de 19 h 00 est rouvert aux réservations.');
		await fireEvent.click(button('Rouvrir'));
		expect(await screen.findByText('Le dîner de 19 h 00 est rouvert aux réservations.')).toBeInTheDocument();
		expect(received.map((form) => [...form])).toEqual([[['seatingId', 's1']]]);
		expect(capacity).toHaveValue(40);
		expect(screen.getAllByText(/non enregistrées/)).not.toHaveLength(0);
	});

	it('sends no closure with the tab, whose buttons are not in its form', async () => {
		open(page(['2099-12-26'], 'Camille Roussel'));
		await dinner();
		const form = document.querySelector<HTMLFormElement>('[data-editor-form="seatings"]')!;
		expect((button('Rouvrir') as HTMLButtonElement).form).not.toBe(form);
		expect(new FormData(form).has('seatingId')).toBe(false);
	});

	it('leads to those who wait for it, even when no day is chosen', async () => {
		open({ ...page(['2099-12-26', '2099-12-27']), waited: [{ id: 's2', day: 'dim. 27 déc. 2099', meal: 'Dîner de 19 h 00', seats: '12 places, aucune libre', waiting: 3 }] } as never);
		// No lunch here: the dinner is open from the start.
		const links = tab().getAllByRole('link', { name: '3 en attente', hidden: true });
		expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin/waitlist?session=s2']);
		expect(noButton('Fermer aux réservations')).toBeNull();
	});

	it('of a programme of several days is named with its day, and closing is offered on a day', async () => {
		open(page(['2099-12-26', '2099-12-27'], 'Camille Roussel'));
		await dinner();
		expect(tab().getAllByText(sentence)).toHaveLength(2);
		expect(tab().getByText(/26\sdéc\., 19\sh\s00/)).toBeInTheDocument();
		expect(noButton('Fermer aux réservations')).not.toBeInTheDocument();
		expect(tab().queryByText(hint)).not.toBeInTheDocument();
	});

	it('is closed from its day, and the programme says so when a time is open', async () => {
		open(page(['2099-12-26', '2099-12-27']));
		await dinner();
		expect(tab().getByText(hint)).toBeInTheDocument();
		expect(tab().getByText(/27\sdéc\. Touchez un jour pour l’en écarter\./)).toBeInTheDocument();
	});
});

// The server warns of it and never refuses it: an older Event may have a table apart at the hour of the others.
describe('two times of a meal that start together', () => {
	const together = () => {
		const data = page(['2099-12-26']);
		const titled = (id: string, titleFr: string) => ({ ...seating(), id, titleFr: titleFr as never });
		data.schedule[0].seatings = [titled('s1', 'Grande table'), titled('s2', 'Table du chef')];
		return data;
	};
	const hours = () => tab().getAllByLabelText(/^Séance de \d/).map((input) => (input as HTMLInputElement).value);
	const sent = () => JSON.parse(field('services').value)[0].seatings.map((one: { id: string; start: string; titleFr: string }) => [one.id, one.start, one.titleFr]);

	it('open like the others, on one line, and what is typed there changes one of them', async () => {
		open(together());
		expect(hours()).toEqual(['19:00']);
		await fireEvent.click(button('Titre, description et badge de la séance de 19 h 00'));
		await fireEvent.input(tab().getByDisplayValue('Table du chef'), { target: { value: 'Table ronde' } });
		expect(sent()).toEqual([['s1', '19:00', 'Grande table'], ['s2', '19:00', 'Table ronde']]);
	});

	it('are told apart once the hour of one is changed: the day has both', async () => {
		open(together());
		const hour = tab().getByLabelText('Séance de 19 h 00');
		await fireEvent.input(hour, { target: { value: '20:30' } });
		await fireEvent.blur(hour);
		expect(hours()).toEqual(['20:30']);
		expect(tab().getByText(/19\sh\s00 · 20\sh\s30/)).toBeInTheDocument();
		expect(sent()).toEqual([['s1', '19:00', 'Grande table'], ['s2', '20:30', 'Table du chef']]);
	});
});

describe('the first date of an Event', () => {
	const cell = (n: number) => button(new RegExp(`^\\S+ ${n} décembre(?! .*Retirer)`));
	const dialog = () => screen.getByRole('dialog', { name: 'Que servez-vous ?', hidden: true });
	const choice = (name: string) => within(dialog()).getByRole('button', { name, hidden: true });

	async function answer(...meals: string[]) {
		await fireEvent.click(cell(10));
		for (const meal of ['Déjeuner', 'Dîner']) expect(choice(meal)).toHaveAttribute('aria-pressed', 'false');
		expect(days()).toEqual([]);
		for (const meal of meals) await fireEvent.click(choice(meal));
		await fireEvent.click(choice('Ajouter'));
		await fireEvent.click(cell(11));
		expect(screen.queryByRole('dialog', { name: 'Que servez-vous ?', hidden: true })).not.toBeInTheDocument();
		return days().map((day) => day.kinds);
	}

	it.each([
		[['Déjeuner'], ['lunch']],
		[['Dîner'], ['dinner']],
		[['Déjeuner', 'Dîner'], ['lunch', 'dinner']],
	])('asked, then %j for this date and the next', async (meals, kinds) => {
		open(page([]));
		expect(await answer(...meals)).toEqual([kinds, kinds]);
	});

	it.each([
		['« Annuler »', () => fireEvent.click(choice('Annuler'))],
		['Escape', () => fireEvent.keyDown(dialog(), { key: 'Escape' })],
	])('adds nothing when the question is closed by %s, and keeps the keyboard on the date', async (_, close) => {
		open(page([]));
		await fireEvent.click(cell(10));
		await fireEvent.click(choice('Dîner'));
		await close();
		expect(days()).toEqual([]);
		expect(cell(10)).toHaveFocus();
		await fireEvent.click(cell(10));
		expect(choice('Dîner')).toHaveAttribute('aria-pressed', 'false');
	});

	it('asks before a period too, and keeps it when the question is closed', async () => {
		open(page([]));
		await fireEvent.click(button(/Ajouter une période/));
		await fireEvent.click(cell(10));
		await fireEvent.click(cell(12));
		await fireEvent.keyDown(dialog(), { key: 'Escape' });
		expect(days()).toEqual([]);
		await fireEvent.click(cell(12));
		await fireEvent.click(choice('Dîner'));
		await fireEvent.click(choice('Ajouter'));
		expect(days()).toHaveLength(3);
	});

	it('is not asked of an Event that has dates', async () => {
		open(page(['2026-12-05']));
		await fireEvent.click(cell(10));
		expect(days()).toHaveLength(2);
	});
});

describe('« Sans limite de places »', () => {
	it('is said next to a time without a limit, and only then', async () => {
		open(page(['2099-12-26']));
		await dinner();
		expect(tab().getByText('Sans limite de places')).toBeInTheDocument();
		await fireEvent.input(document.getElementById('venue-capacity')!, { target: { value: '40' } });
		expect(tab().queryByText('Sans limite de places')).not.toBeInTheDocument();
	});
});

import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { leaveFor } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';

/** An Event as the page receives it: a dinner on each of its days. */
const saved = (id: string, titleFr: string, visibility: 'draft' | 'public', dates: string[]) => ({
	event: { id, titleFr, visibility, timeZone: 'Europe/Paris', media: [] },
	days: dates.map((date) => ({ date, kinds: ['dinner'] })),
	schedule: dates.map((date) => ({ serviceId: `${id}-${date}`, date, kind: 'dinner', defaultDurationMinutes: 120, seatings: [] })),
	reservations: [],
	promoCodes: [],
	hasReservations: true,
});
const original = saved('original', 'Table d’hiver', 'public', ['2099-12-27', '2099-12-28']);
const copy = saved('copy', 'Copie de Table d’hiver', 'draft', ['2100-02-20', '2100-02-21']);

const server = vi.fn<typeof fetch>();
const asked = () => server.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`);

/** Opens an Event, then others over it: SvelteKit keeps the page, and gives it the data of the next one. */
function open(data: unknown) {
	const { rerender } = render(WithToasts, { component: EventPage, data, form: null });
	return (next: unknown) => rerender({ data: next });
}

const field = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
/** The days that the page would save. */
const days = () => JSON.parse(field('days').value).map((day: { date: string }) => day.date);
const pressDay = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name, hidden: true }));
async function type(name: string, value: string) {
	await fireEvent.focusIn(field(name));
	await fireEvent.input(field(name), { target: { value } });
}

describe('the page of an Event, when another one opens over it', () => {
	beforeEach(() => {
		server.mockImplementation(async () => Response.json([]));
		vi.stubGlobal('fetch', server);
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('shows the copy that « Dupliquer » has just made, and would save its days', async () => {
		const openOver = open(original);
		expect(screen.getByRole('button', { name: 'Public' })).toBeVisible();
		server.mockClear();

		await openOver(copy);
		expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Copie de Table d’hiver');
		expect(screen.getByRole('button', { name: 'Brouillon' })).toBeVisible();
		expect(field('titleFr')).toHaveValue('Copie de Table d’hiver');
		expect(days()).toEqual(['2100-02-20', '2100-02-21']);
		// The people and tasks of the copy, not those of the original.
		await waitFor(() => expect(asked()).toContain('GET /api/admin/events/copy/tasks'));
		expect(asked()).toContain('GET /api/admin/events/copy/staff');
	});

	it('adds a day to the copy, and shows the original as it is saved on the way back', async () => {
		const openOver = open(original);
		await openOver(copy);
		await pressDay(/^mercredi 24 février/);
		expect(days()).toEqual(['2100-02-20', '2100-02-21', '2100-02-24']);

		await openOver(original);
		expect(days()).toEqual(['2099-12-27', '2099-12-28']);
	});

	it('still asks before a change is lost, once back from the copy', async () => {
		const back = vi.spyOn(history, 'go').mockImplementation(() => {});
		const openOver = open(copy);
		// A draft first asks the server to delete it if it is empty, then lets go.
		expect(leaveFor('/admin/events/original', 'popstate')).toBe(false);
		await waitFor(() => expect(back).toHaveBeenCalledWith(-1));
		expect(asked()).toContain('POST /admin/events/copy/leave');
		expect(leaveFor('/admin/events/original', 'popstate')).toBe(true);

		await openOver(original);
		await type('titleFr', 'Table de printemps');
		expect(leaveFor('/admin/events')).toBe(false);
		expect(await screen.findByRole('dialog', { name: 'Quitter sans enregistrer ?' })).toBeVisible();
	});

	it('asks the server to delete the empty draft one leaves, whatever was open before it', async () => {
		const openOver = open(original);
		await openOver(copy);
		server.mockClear();

		expect(leaveFor('/admin/events')).toBe(false);
		await waitFor(() => expect(leaveFor('/admin/events')).toBe(true));
		expect(asked()).toEqual(['POST /admin/events/copy/leave']);
	});
});

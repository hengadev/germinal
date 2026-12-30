import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { flushSync, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from '../../src/routes/(staff)/staff/taches/+page.svelte';
import { answerWith } from './app-forms.ts';
import WithToaster from './WithToaster.svelte';

const task = (title: string, more: object = {}) => ({
	id: title,
	title,
	description: null,
	dueDate: null,
	status: 'pending',
	priority: 'medium',
	...more
});

/** Read on 25 December at 17 h 00 in Paris. */
function open(tasks: ReturnType<typeof task>[]) {
	render(WithToaster, {
		component: Page,
		data: {
			readAt: '2026-12-25T16:00:00Z',
			groups: [{ event: { id: 'e1', titleFr: 'Table d’hiver', titleEn: null, timeZone: 'Europe/Paris' }, tasks }]
		}
	});
}

const card = (title: string) => screen.getByRole('heading', { name: title }).parentElement!;
/** As it is read: the hours are held together by non-breaking spaces. */
const read = (element: Element) => element.textContent!.replace(/\s+/g, ' ').trim();

const phoneZone = process.env.TZ;

describe.each(['Europe/Paris', 'Europe/London'])('« Mes tâches », on a phone set to %s', (zone) => {
	beforeEach(() => {
		process.env.TZ = zone;
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
	});
	afterEach(() => {
		process.env.TZ = phoneZone;
		vi.unstubAllGlobals();
	});

	it('says when each task is due, on the clock of the Event', () => {
		open([
			task('Allumer', { dueDate: new Date('2026-12-25T15:33:00Z') }),
			task('Dresser', { dueDate: new Date('2026-12-24T17:00:00Z') }),
			task('Ranger', { dueDate: new Date('2026-12-25T23:30:00Z'), priority: 'high' }),
			task('Compter', { dueDate: new Date('2026-12-28T09:00:00Z') }),
			task('Balayer')
		]);

		expect(read(card('Allumer'))).toContain('En retard · aujourd’hui à 16 h 33');
		expect(read(card('Dresser'))).toContain('En retard · hier à 18 h 00');
		// Already the 26th in Paris.
		expect(read(card('Ranger'))).toContain('Demain à 0 h 30');
		expect(read(card('Ranger'))).toContain('Priorité haute');
		expect(read(card('Compter'))).toContain('Le 28 décembre à 10 h 00');
		expect(read(card('Balayer'))).not.toMatch(/ h |Priorité/);
	});

	it('says « Aujourd’hui » for what is still to come today, and no delay once done', async () => {
		open([
			task('Servir', { dueDate: new Date('2026-12-25T18:00:00Z') }),
			task('Fini', { dueDate: new Date('2026-12-24T17:00:00Z'), status: 'done' })
		]);
		await fireEvent.click(screen.getByRole('button', { name: 'Toutes' }));

		expect(read(card('Servir'))).toContain('Aujourd’hui à 19 h 00');
		expect(read(card('Fini'))).toContain('Hier à 18 h 00');
		expect(read(card('Fini'))).not.toContain('En retard');
	});
});

describe('« Terminée »', () => {
	const fetched = vi.fn<typeof fetch>();
	const title = 'Mettre les vins au frais';
	const undo = { taskId: title, status: 'in_progress', stamp: '2026-12-25T16:00:01.000Z' };

	beforeEach(() => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		// The toasts fly in and out, which the browser of the tests cannot: over at once.
		Element.prototype.animate = vi.fn(
			() =>
				({
					cancel() {},
					set onfinish(done: () => void) {
						queueMicrotask(done);
					}
				}) as never
		);
		fetched.mockReset();
		fetched.mockImplementation(async () => new Response(JSON.stringify({ type: 'success', status: 200 })));
		vi.stubGlobal('fetch', fetched);
		answerWith({ type: 'success', status: 200, location: '/', data: { success: true, undo } });
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	async function finish() {
		open([task(title, { status: 'in_progress', description: 'Les blancs d’abord, puis le champagne.' })]);
		await fireEvent.change(screen.getByRole('combobox'), { target: { value: 'done' } });
		await vi.waitFor(() => screen.getByText(`${title} : terminée`));
	}

	it('shows the whole description, and names the finished task with « Annuler »', async () => {
		await finish();
		expect(screen.getByText('Les blancs d’abord, puis le champagne.')).not.toHaveClass('line-clamp-2');
		expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
	});

	it('sends the task back where it was', async () => {
		await finish();
		await fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));

		await vi.waitFor(() => screen.getByText(`${title} : en cours`));
		const [url, init] = fetched.mock.calls.find(([url]) => String(url).includes('undoTaskStatus'))!;
		expect(url).toBe('/staff/taches?/undoTaskStatus');
		expect(Object.fromEntries(init!.body as URLSearchParams)).toEqual(undo);
	});

	it('says that a colleague changed it, instead of « Annuler »', async () => {
		fetched.mockImplementation(async () =>
			new Response(
				JSON.stringify({ type: 'failure', status: 409, data: { error: 'La tâche a été modifiée entre-temps : rien n’a été annulé.' } })
			)
		);
		await finish();
		await fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));

		await vi.waitFor(() => screen.getByText('La tâche a été modifiée entre-temps : rien n’a été annulé.'));
	});

	it('keeps « Annuler » within reach when the request gets no answer', async () => {
		await finish();
		fetched.mockRejectedValue(new TypeError('Failed to fetch'));
		await fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));

		await vi.waitFor(() => screen.getByText('Pas de réseau. Réessayez dans un instant.'));
		expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
	});
});

describe('the state of a task', () => {
	it('is shown once, by the menu of states', () => {
		open([task('Balayer', { status: 'in_progress' })]);

		expect(screen.getByRole('combobox', { name: 'Statut de la tâche' })).toHaveValue('in_progress');
		expect(screen.getAllByText('En cours')).toHaveLength(1);
	});
});

import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tick } from 'svelte';
import JournalPage from '../../src/routes/(admin)/admin/audit-log/+page.svelte';
import { snapshots } from './app-navigation.ts';

const entry = (id: string, name: string) => ({
	id,
	at: '2030-12-25T10:00:00.000Z',
	by: 'Camille Roy',
	sentence: [{ text: `Réservation d’${name}`, href: `/admin/reservations/${id}` }, { text: ' annulée' }],
});

const data = (rest: Record<string, unknown> = {}) =>
	({ entries: [entry('a', 'Alice')], next: 'cursor-a', total: 2, people: [], par: '', type: '', filtered: false, ...rest }) as never;

const links = (name: string) => screen.queryAllByRole('link', { name: `Réservation d’${name}` });

afterEach(() => vi.unstubAllGlobals());

describe('the page of the Journal', () => {
	it('says the same sentence in the table and in the cards of a phone, with « Par »', () => {
		render(JournalPage, { data: data() });
		expect(links('Alice')).toHaveLength(2);
		expect(screen.getByRole('columnheader', { name: 'Par' })).toBeTruthy();
		expect(screen.getByRole('listitem').textContent).toContain('Réservation d’Alice annulée');
		expect(screen.getByRole('listitem').textContent).toContain('Par Camille Roy');
	});

	it('adds the lines that follow the last one shown, and keeps them for a Back', async () => {
		const fetched = vi.fn(async (_url: string) => Response.json({ entries: [entry('b', 'Élise')], next: null }));
		vi.stubGlobal('fetch', fetched);
		vi.stubGlobal('scrollTo', vi.fn());
		render(JournalPage, { data: data({ type: 'argent', filtered: true }) });
		expect(snapshots.get('admin-journal-lines')!.capture()).toBeNull();

		await fireEvent.click(screen.getByRole('button', { name: 'Afficher plus' }));
		await waitFor(() => expect(links('Élise')).toHaveLength(2));
		expect(fetched.mock.calls[0][0]).toBe('/api/admin/audit-log?par=&type=argent&apres=cursor-a');
		expect(links('Alice')).toHaveLength(2);
		expect(screen.queryByRole('button', { name: 'Afficher plus' })).toBeNull();
		await waitFor(() => expect(document.activeElement?.textContent).toBe('Tout est affiché.'));

		const kept = snapshots.get('admin-journal-lines')!.capture();
		expect(kept).toMatchObject({ lines: [{ id: 'a' }, { id: 'b' }], next: null });
	});

	it('gives those lines back after a Back', async () => {
		vi.stubGlobal('scrollTo', vi.fn());
		render(JournalPage, { data: data() });
		snapshots.get('admin-journal-lines')!.restore({
			chosen: '|',
			lines: [entry('a', 'Alice'), entry('b', 'Élise')],
			next: null,
			main: 0,
			window: 400,
		});
		await tick();
		expect(links('Élise')).toHaveLength(2);
		await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith(0, 400));
	});
});

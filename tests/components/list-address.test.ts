/**
 * The one way the lists read and write what is chosen: in the address, without losing a
 * letter, the cursor or the page behind.
 */
import { fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { oneOf } from '#lib/utils/list-address.svelte.ts';
import ListChoices from './ListChoices.svelte';
import { arriveAt, arriveFrom, goto } from './app-navigation.ts';
import { settle, start } from './app-navigating.svelte.ts';

const goTo = (address: string) => history.replaceState(null, '', address);
const shown = () => location.pathname + location.search;
const asked = () => goto.mock.calls.map(([url]) => String(url).replace(location.origin, ''));
const after = async (ms: number) => {
	await tick();
	vi.advanceTimersByTime(ms);
	await tick();
};
const field = () => screen.getByLabelText('Recherche') as HTMLInputElement;
const type = (value: string) => fireEvent.input(field(), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
	vi.useFakeTimers();
	settle();
	goto.mockImplementation(async (url) => goTo(String(url)));
});
afterEach(() => {
	vi.useRealTimers();
	goto.mockReset();
	goTo('/');
});

const draw = (address = '/admin/demandes') => {
	goTo(address);
	return render(ListChoices);
};

describe('the search', () => {
	it('asks once the typing stops, in place of the address, keeping the cursor', async () => {
		draw();
		field().focus();
		for (const typed of ['c', 'ce', 'cer']) {
			await type(typed);
			await after(100);
		}
		expect(goto).not.toHaveBeenCalled();
		await after(300);
		expect(asked()).toEqual(['/admin/demandes?search=cer']);
		expect(goto.mock.calls[0][1]).toEqual({ replace: true, reset: false });
		expect(field()).toHaveFocus();
		expect(field().value).toBe('cer');
	});

	it('loses no letter when the answer comes late', async () => {
		draw();
		await type('cer');
		await after(300);
		await type('ceram');
		// The answer to « cer » arrives now.
		arriveAt('/admin/demandes?search=cer', { type: 'goto' });
		expect(field().value).toBe('ceram');
		await after(300);
		expect(shown()).toBe('/admin/demandes?search=ceram');
	});

	it('writes nothing over another page being opened', async () => {
		draw();
		await type('cer');
		start(new URL('/admin/demandes/1', location.href), 'link', false);
		await after(300);
		expect(goto).not.toHaveBeenCalled();
	});

	it('shows again what the address says after a Back or a link', async () => {
		draw('/admin/demandes?search=cer');
		await type('ceram');
		goTo('/admin/demandes');
		arriveAt('/admin/demandes');
		await after(300);
		expect(field().value).toBe('');
		expect(goto).not.toHaveBeenCalled();
	});

	it('reads it on the page opened with Back', () => {
		arriveFrom('/admin/demandes/1', 'popstate');
		draw('/admin/demandes?search=cer');
		expect(field().value).toBe('cer');
	});
});

describe('a menu', () => {
	it('is written at once, with what is typed, and starts again at the first page', async () => {
		draw('/admin/clients?page=3&sort=visits&erased=1');
		await type('helene');
		await press('Perdues');
		expect(asked()).toEqual(['/admin/clients?sort=visits&search=helene&status=lost']);
		await after(300);
		expect(goto).toHaveBeenCalledOnce();
	});

	it('keeps what an answer still awaited was asked for', async () => {
		goto.mockImplementation(async (url) => start(new URL(String(url)), 'goto', false));
		draw();
		await press('Perdues');
		await type('cer');
		await after(300);
		expect(asked()[1]).toBe('/admin/demandes?status=lost&search=cer');
	});

	it('asks nothing of the server for what the page filters itself', async () => {
		draw('/admin/team?search=nora');
		await press('Staff');
		expect(shown()).toBe('/admin/team?search=nora&tab=staff');
		expect(goto.mock.calls[0][1]).toMatchObject({ shallow: true, replace: true });
		expect(screen.getByTestId('tab')).toHaveTextContent('staff');
	});

	it('is emptied with the search by a way back to the whole list', async () => {
		draw('/admin/demandes?search=cer&status=lost&sort=oldest');
		await press('Tout');
		await after(300);
		expect(shown()).toBe('/admin/demandes?sort=oldest');
		expect(field().value).toBe('');
	});

	it('takes a value that is none of its choices for the whole list', () => {
		expect(oneOf('lost', ['new', 'lost'])).toBe('lost');
		expect(oneOf('xyz', ['new', 'lost'])).toBe('');
		expect(oneOf(null, ['new', 'lost'])).toBe('');
	});
});

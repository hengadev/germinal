/**
 * « ← Retour » goes back to where one came from, and never out of the app: a page opened from
 * an email or in a new tab leads to its list.
 */
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BackLink from '../../src/lib/components/admin/BackLink.svelte';
import { HISTORY_METADATA, notePage, stepsBack } from '#lib/utils/way-back.ts';

const state = (historyIndex: number) => ({ [HISTORY_METADATA]: { historyIndex } });
let index = 0;
/** Opens a page from the one on screen, as a link of the app does. */
const open = (path: string) => {
	history.pushState(state(++index), '', path);
	notePage();
};
/** The first page of a tab: its place in the history has nothing noted before it. */
const arrive = (path: string) => {
	index += 1000;
	history.pushState(state(index), '', path);
	notePage();
};
/** What the link does when clicked: how far back it goes, or the address it follows. */
async function click() {
	const link = screen.getByRole('link', { name: 'Retour' });
	const followed = await fireEvent.click(link);
	return followed ? link.getAttribute('href') : history.go;
}

beforeEach(() => {
	sessionStorage.clear();
	vi.spyOn(history, 'go').mockImplementation(() => {});
});
afterEach(() => {
	vi.restoreAllMocks();
	history.replaceState(null, '', '/');
});

const draw = () => render(BackLink, { href: '/admin/reservations' });

describe('the way back', () => {
	it('returns to the page one came from, with what it was filtered by', async () => {
		arrive('/admin/a-traiter');
		open('/admin/reservations/r1');
		draw();
		await click();
		expect(history.go).toHaveBeenCalledExactlyOnceWith(-1);
	});

	it('leads to the list when the page was opened from outside', async () => {
		arrive('/admin/reservations/r1');
		draw();
		expect(await click()).toBe('/admin/reservations');
		expect(history.go).not.toHaveBeenCalled();
	});

	it('goes back one page at a time after two', async () => {
		arrive('/admin/clients');
		open('/admin/clients/abc');
		open('/admin/reservations/r1');
		draw();
		await click();
		await click();
		expect(history.go).toHaveBeenCalledExactlyOnceWith(-1);
		// Back on the Client: the next one goes to the Clients, not forward again.
		history.replaceState(state(index - 1), '', '/admin/clients/abc');
		await fireEvent.popState(window);
		await click();
		expect(history.go).toHaveBeenLastCalledWith(-1);
		history.replaceState(state(index - 2), '', '/admin/clients');
		expect(stepsBack()).toBe(0);
	});

	it('steps over the other entries of the page on screen', () => {
		arrive('/admin/events');
		open('/admin/events/e1');
		open('/admin/events/e1#tarifs');
		expect(stepsBack()).toBe(2);
	});

	it('never goes back to a page that is not one of the Admin', () => {
		arrive('/login');
		open('/admin/reservations/r1');
		expect(stepsBack()).toBe(0);
		expect(sessionStorage.getItem('germinal:way-back')).not.toContain('login');
	});

	it('writes nothing on the device of a visitor of the public site', () => {
		arrive('/events');
		open('/tickets/a-secret-key');
		expect(sessionStorage).toHaveLength(0);
	});

	it('forgets a page of the Admin whose place another one has taken', () => {
		arrive('/admin/clients');
		open('/admin/reservations');
		history.replaceState(state(index), '', '/login');
		notePage();
		open('/admin/a-traiter');
		expect(stepsBack()).toBe(0);
	});

	it('leads to the list where the browser keeps nothing', async () => {
		arrive('/admin/a-traiter');
		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new DOMException('Access is denied for this document.', 'SecurityError');
		});
		open('/admin/reservations/r1');
		draw();
		expect(await click()).toBe('/admin/reservations');
	});

	it('reads the number that SvelteKit gives each page', () => {
		const kit = 'node_modules/@sveltejs/kit/src/runtime/client';
		expect(readFileSync(`${kit}/constants.js`, 'utf8')).toContain(`HISTORY_METADATA_KEY = '${HISTORY_METADATA}'`);
		expect(readFileSync(`${kit}/client.js`, 'utf8')).toContain('historyIndex: (current_history_index +=');
	});
});

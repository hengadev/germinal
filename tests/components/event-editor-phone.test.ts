import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { accept, refuse } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

const LONGEST = 'Rencontres nocturnes autour du pain, du levain et des céréales anciennes';

function open(visibility: 'draft' | 'public') {
	const data = {
		event: { id: 'dinner', titleFr: LONGEST, visibility, timeZone: 'Europe/Paris', media: [] },
		days: [],
		schedule: [],
		pricing: { menus: [], services: [], currency: 'EUR' },
		reservations: [],
		promoCodes: [],
		hasReservations: true,
	};
	return render(WithToasts, { component: EventPage, data, form: null });
}

beforeEach(() => {
	vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
});
afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	location.hash = '';
});

describe('the line of the state of saving, on a phone', () => {
	const line = () => document.querySelector<HTMLElement>('[data-save-state]')!;
	/** What a phone shows of it: jsdom reads no class. */
	function says() {
		const shown = line().cloneNode(true) as HTMLElement;
		for (const wide of shown.querySelectorAll('.max-lg\\:hidden, .max-xl\\:hidden, .max-sm\\:hidden')) wide.remove();
		return shown.textContent!.replace(/\s+/g, ' ').trim();
	}
	/** The line it is on has its height whatever it says, and never a second one. */
	function isOneLine() {
		expect(line().parentElement).toHaveClass('max-lg:h-8', 'max-lg:whitespace-nowrap', 'max-lg:overflow-hidden');
		expect(line()).toHaveClass('max-xl:whitespace-nowrap');
	}
	async function type(value: string) {
		const title = document.querySelector<HTMLInputElement>('[name="titleFr"]')!;
		await fireEvent.focusIn(title);
		await fireEvent.input(title, { target: { value } });
	}

	it('has its place before anything is typed', () => {
		open('public');
		isOneLine();
		expect(says()).toBe('');
	});

	it('follows a Draft that saves itself, in the same place', async () => {
		accept('Enregistré.');
		open('draft');
		const place = line();
		await type('Table de printemps');
		await waitFor(() => expect(says()).toBe('Non enregistré'));
		isOneLine();
		await waitFor(() => expect(says()).toBe('Enregistré'), { timeout: 5000 });
		// That it is not online is said beside it, in one word.
		expect(screen.getByText('Brouillon', { selector: 'p > span' })).toHaveClass('lg:hidden');
		isOneLine();
		expect(line()).toBe(place);
	});

	it('says of a public Event only that it is not saved', async () => {
		open('public');
		await type('Table de printemps');
		await waitFor(() => expect(says()).toBe('Non enregistré'));
		isOneLine();
	});

	it('keeps one line when the server refuses', async () => {
		refuse('Titre refusé.');
		open('draft');
		await type('Table de printemps');
		await waitFor(() => expect(says()).toMatch(/^(Non enregistré — à corriger|Échec — Réessayer)/), { timeout: 5000 });
		isOneLine();
	});

	it('keeps the title on the line of the way back, cut where it has no room', () => {
		open('public');
		const title = screen.getByRole('heading', { level: 1, name: LONGEST });
		expect(title).toHaveClass('max-lg:truncate');
		expect(title.previousElementSibling).toContainElement(screen.getByRole('link', { name: /Retour/ }));
	});

	it('leaves the name of the app to the other pages', () => {
		open('public');
		expect(screen.getByRole('link', { name: /Retour/ })).toHaveClass('max-lg:size-11');
	});
});

describe('the tabs of the editor, on a screen that shows a few of them', () => {
	const TAB = 100;
	const SCREEN = 358;
	const tabs = () => within(screen.getByRole('tablist', { name: 'Sections de l’événement' })).getAllByRole('tab');
	const strip = () => screen.getByRole('tablist', { name: 'Sections de l’événement' }).parentElement!;
	/** Whole, and out of the fade of an edge where more is hidden. */
	function inView(name: string) {
		const start = tabs().findIndex((tab) => tab.textContent?.trim() === name) * TAB - strip().scrollLeft;
		expect(start).toBeGreaterThanOrEqual(40);
		expect(start + TAB).toBeLessThanOrEqual(SCREEN - 40);
	}

	beforeEach(() => {
		vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
			return this.id.startsWith('tab-') ? tabs().indexOf(this) * TAB : 0;
		});
		vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(TAB);
		vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(SCREEN);
		vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(() => 15 * TAB);
	});

	it('gives French names to all of them, at the same addresses', () => {
		open('public');
		expect(screen.getByRole('tab', { name: 'Staff' })).toHaveAttribute('id', 'tab-team');
		expect(screen.getByRole('tab', { name: 'Tâches' })).toHaveAttribute('id', 'tab-tasks');
	});

	it('brings into view the tab that the address opens', async () => {
		location.hash = '#reservations';
		open('public');
		await waitFor(() => expect(screen.getByRole('tab', { name: 'Réservations' })).toHaveAttribute('aria-selected', 'true'));
		inView('Réservations');
		expect(strip()).toHaveAttribute('data-more', 'both');
	});

	it('follows a tab that is pressed, and moves nothing else', async () => {
		const intoView = vi.fn();
		vi.stubGlobal('scrollTo', intoView);
		Element.prototype.scrollIntoView = intoView;
		open('public');
		expect(strip().scrollLeft).toBe(0);
		expect(strip()).toHaveAttribute('data-more', 'end');
		await fireEvent.click(screen.getByRole('tab', { name: 'Bilan' }));
		await waitFor(() => inView('Bilan'));
		expect(intoView).not.toHaveBeenCalled();
	});

	it('follows the arrows of the keyboard', async () => {
		open('public');
		const first = screen.getByRole('tab', { name: /^Essentiel/ });
		first.focus();
		await fireEvent.keyDown(first, { key: 'End' });
		expect(screen.getByRole('tab', { selected: true, name: 'Portfolio' })).toHaveFocus();
		await waitFor(() => expect(strip().scrollLeft).toBeGreaterThan(1000));
		await fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
		expect(screen.getByRole('tab', { selected: true, name: /^Essentiel/ })).toHaveFocus();
		await waitFor(() => expect(strip().scrollLeft).toBe(0));
	});

	it('fades no edge once its end is reached', async () => {
		open('public');
		strip().scrollLeft = 15 * TAB - SCREEN;
		await fireEvent.scroll(strip());
		expect(strip()).toHaveAttribute('data-more', 'start');
		vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(SCREEN);
		strip().scrollLeft = 0;
		await fireEvent.scroll(strip());
		expect(strip()).not.toHaveAttribute('data-more');
	});
});

describe('« Dates & séances », on a phone', () => {
	it('names the button of a period whole, and lets no card be wider than the screen', () => {
		open('public');
		const button = document.querySelector<HTMLElement>('#panel-dates-seances button[aria-pressed="false"]')!;
		expect(button.textContent?.trim()).toBe('Ajouter une période');
		// Without a column that may shrink, both cards take the width of the widest thing in them.
		const cards = button.closest('section')!.parentElement!;
		expect(cards).toHaveClass('grid-cols-[minmax(0,1fr)]', 'xl:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)]');
	});
});

import { fireEvent, render, screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(staff)/staff/events/[id]/+page.svelte';
import ListPage from '../../src/routes/(staff)/staff/+page.svelte';
import WithToasts from './WithToasts.svelte';

beforeEach(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	Element.prototype.scrollIntoView = () => {};
});
afterEach(() => vi.unstubAllGlobals());

/** The text as it is read: the hours are held together by non-breaking spaces. */
const read = () => document.body.textContent!.replace(/\s+/g, ' ');

const dinner = [{ kind: 'dinner', times: ['19:00', '21:15'] }];

function eventPage(about: object, more: { openTasks?: number; permissions?: string[]; day?: string } = {}) {
	render(WithToasts, {
		component: EventPage as never,
		data: {
			event: { id: 'e1', titleFr: 'Table d’hiver', titleEn: null, timeZone: 'Europe/Paris' },
			access: { day: more.day ?? null, permissions: more.permissions ?? ['guest_list'] },
			staffRoleName: 'Responsable',
			arrivees: null,
			brief: { general: null, roles: [] },
			about: {
				days: [{ date: '2026-12-25', meals: dinner }],
				place: ['La Halle', '12 rue des Lilas', '75011 Paris'],
				moment: 'before',
				...about
			},
			openTasks: more.openTasks ?? 0
		}
	});
}

describe('the head of the Event page', () => {
	it('gives the date, the hours and the address, which opens the map', () => {
		eventPage({});

		expect(read()).toContain('Vendredi 25 décembre 2026');
		expect(read()).toContain('Dîner : 19 h 00 et 21 h 15');
		const map = screen.getByRole('link', { name: /12 rue des Lilas/ });
		expect(map).toHaveAttribute(
			'href',
			'https://www.google.com/maps/search/?api=1&query=La%20Halle%2C%2012%20rue%20des%20Lilas%2C%2075011%20Paris'
		);
		expect(map).toHaveAttribute('rel', 'noopener noreferrer');
		expect(read()).toContain('La liste des clients s’ouvrira ici le jour même.');
		expect(screen.queryByRole('link', { name: /à faire/ })).toBeNull();
	});

	it('says each Day apart when their hours differ', () => {
		eventPage({
			days: [
				{ date: '2026-12-31', meals: dinner },
				{ date: '2027-01-01', meals: [{ kind: 'lunch', times: ['12:00'] }, ...dinner] }
			]
		});

		expect(read()).toContain('Du 31 décembre 2026 au 1er janvier 2027');
		expect(read()).toContain('Jeu. 31 déc. · Dîner : 19 h 00 et 21 h 15');
		expect(read()).toContain('Ven. 1er janv. · Déjeuner : 12 h 00 · Dîner : 19 h 00 et 21 h 15');
	});

	it('does not promise the days between two that are apart', () => {
		eventPage({ days: [{ date: '2026-12-18', meals: dinner }, { date: '2026-12-25', meals: dinner }] });

		expect(read()).toContain('18 décembre et 25 décembre 2026');
		expect(screen.getAllByText(/^Dîner/)).toHaveLength(1);
	});

	it('while the Day is under way, leaves the place to the guests and opens on a tap', async () => {
		eventPage({ moment: 'during' }, { day: '2026-12-25' });

		expect(read()).not.toContain('La Halle');
		// The day and the role wait with them: the line of the name is all there is above the tabs.
		expect(read()).not.toContain('Jour en cours');
		const opener = screen.getByRole('button', { name: 'Dates et lieu', expanded: false });
		await fireEvent.click(opener);
		expect(read()).toContain('Jour en cours : vendredi 25 décembre 2026');
		expect(screen.getByRole('link', { name: /12 rue des Lilas/ })).toBeVisible();
		expect(read()).toContain('Dîner : 19 h 00 et 21 h 15');
		await fireEvent.click(opener);
		expect(read()).not.toContain('La Halle');
	});

	it('says when the Event ended', () => {
		eventPage({ moment: 'after', days: [{ date: '2026-12-25', meals: dinner }, { date: '2026-12-26', meals: dinner }] });

		expect(read()).toContain('Du 25 au 26 décembre 2026');
		expect(read()).toContain('Événement terminé le 26 décembre.');
		expect(read()).not.toContain('s’ouvrira');
	});

	it('promises no guest list to someone who will not have one', () => {
		eventPage({}, { permissions: ['tasks'] });

		expect(read()).not.toContain('s’ouvrira');
	});

	it.each([
		[1, '1 tâche à faire'],
		[3, '3 tâches à faire']
	])('links to the %i task(s) left to do', (openTasks, name) => {
		eventPage({}, { openTasks });

		expect(screen.getByRole('link', { name })).toHaveAttribute('href', '/staff/taches');
	});
});

const item = (title: string, when: string, visibility = 'public') => ({
	event: { id: title, titleFr: title, titleEn: null, timeZone: 'Europe/Paris', startDate: null, endDate: null, visibility },
	days: ['2026-12-25'],
	staffRoleName: 'Bar',
	when
});

const list = (assignments: ReturnType<typeof item>[], role = 'staff') =>
	render(ListPage, { data: { assignments, user: { role }, scanTargets: [] } as never });

describe('« Mes événements »', () => {
	const long = 'Rencontres nocturnes autour du pain, du levain et des fermentations de l’hiver';

	it('has three titles, the past folded, whole names and « Brouillon »', () => {
		list([item(long, 'now'), item('Printemps', 'upcoming', 'draft'), item('Automne', 'past')]);

		expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
			'En ce moment',
			'À venir',
			'Passés'
		]);
		const folded = screen.getByRole('heading', { name: 'Passés' }).closest('details')!;
		expect(folded.open).toBe(false);
		expect(within(folded).getByRole('heading', { name: 'Automne' })).toBeInTheDocument();
		expect(screen.getByRole('heading', { name: long })).not.toHaveClass('truncate');
		expect(screen.getByRole('link', { name: /Printemps/ })).toHaveTextContent('Brouillon');
		expect(screen.getByRole('link', { name: /Rencontres/ })).not.toHaveTextContent('Brouillon');
		expect(screen.getByRole('link', { name: /Rencontres/ })).toHaveTextContent('Vendredi 25 décembre 2026');
	});

	it('shows no title without an Event under it', () => {
		list([item('Printemps', 'upcoming')]);

		expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['À venir']);
	});

	it.each([
		['no Event', []],
		['nothing but past ones', [item('Automne', 'past')]]
	])('tells someone with %s that an email will come', (_has, items) => {
		list(items);

		expect(read()).toContain('Vous recevrez un email dès que vous serez affecté·e à un événement.');
	});
});

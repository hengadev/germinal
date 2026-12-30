/**
 * Every button says what it does, and no two of a list sound the same: the pages that have rows
 * with actions are drawn and read, and every `.svelte` file of the Admin app is read for a
 * button that would be a picture alone.
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'svelte/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import TalentCategoriesTab from '../../src/lib/components/admin/TalentCategoriesTab.svelte';
import Demandes from '../../src/routes/(admin)/admin/demandes/+page.svelte';
import Emails from '../../src/routes/(admin)/admin/emails/+page.svelte';
import Tasks from '../../src/routes/(admin)/admin/events/[id]/Tasks.svelte';
import Team from '../../src/routes/(admin)/admin/events/[id]/Team.svelte';
import Events from '../../src/routes/(admin)/admin/events/+page.svelte';
import TalentsTab from '../../src/routes/(admin)/admin/talents/TalentsTab.svelte';
import AdminTab from '../../src/routes/(admin)/admin/team/AdminTab.svelte';
import RolesTab from '../../src/routes/(admin)/admin/team/RolesTab.svelte';
import StaffTab from '../../src/routes/(admin)/admin/team/StaffTab.svelte';
import Waitlist from '../../src/routes/(admin)/admin/waitlist/+page.svelte';
import PaymentLog from '../../src/routes/(admin)/admin/webhooks/+page.svelte';
import { goto } from './app-navigation.ts';
import { choose, menuName, openMenu, menuItems } from './row-menu.ts';
import { failedEmail, sentEmail, sentEmails } from './sent-email.ts';
import WithToasts from './WithToasts.svelte';

const account = (id: string, firstName: string) => ({
	id, firstName, lastName: 'Lambert', email: `${id}@example.com`, phone: null, role: 'staff', createdAt: '2026-12-21T10:00:00Z',
	invitation: 'waiting', deactivatedAt: null, formerRole: null, eventsToCome: []
});
const people = [account('a', 'Anna'), account('b', 'Bruno')];
const assigned = people.map((user) => ({
	id: `${user.id}-here`, userId: user.id, user, staffRole: { id: 'bar', name: 'Bar', permissions: [] },
	grantedPermissions: [], withdrawnPermissions: [], createdAt: '2026-12-21T10:00:00Z'
}));
const task = (id: string, title: string) => ({
	id, title, description: null, assignedTo: null, assignedToUser: null, dueDate: null, status: 'pending', priority: 'low'
});
const role = (id: string, name: string) => ({ id, name, permissions: [], archivedAt: null, assignmentCount: 0, peopleCount: 0 });
const event = (id: string, titleFr: string) => ({
	id, titleFr, titleEn: null, locationFr: 'Lyon', locationEn: null, visibility: 'public', isSpotlight: false,
	startDate: '2099-02-11T00:00:00Z', endDate: '2099-02-11T22:00:00Z', timeZone: 'Europe/Paris', updatedAt: '2026-12-01T00:00:00Z',
	coverMedia: null
});
const talent = (id: string, firstName: string) => ({ id, firstName, lastName: 'Blum', roleEn: 'Chef', bioEn: '', published: id === 't1' });
const category = (id: string, displayNameFr: string) => ({ id, displayNameFr, displayNameEn: `${displayNameFr} en`, published: true, talentCount: 0 });
const demande = (id: string, name: string) => ({
	id, name, email: `${id}@example.com`, inquiryType: 'other', status: 'new', createdAt: new Date(0), updatedAt: new Date(0)
});

const person = (name: string, rank: number) => ({
	id: name, name, email: `${name}@example.com`, phone: `+336123456${name.charCodeAt(0)}`, quantity: 1, rank, state: 'waits', says: 'En attente',
	asked: 'Demande du 27 déc. à 9 h 12', hasRoom: true
});
const line = (id: string, event: string, ...names: string[]) => ({
	id, event, day: 'ven. 22 janv.', meal: 'Dîner de 19 h 00', seats: '12 places, 2 libres', free: 2, waiting: names.length, off: null, closed: false,
	next: names.map((name) => ({ name, quantity: 1 })), people: names.map((name, at) => person(name, at + 1))
});
const payment = (id: string, guestName: string) => ({
	id, stripePaymentIntentId: `cs_${id}`, status: 'pending', amount: 13000, currency: 'EUR', lastError: null, createdAt: '2026-12-29T13:05:00.000Z',
	next: 'confirm', reservation: { id, guestName, status: 'pending', sessionTitle: 'Dîner', eventTitle: 'Table d’hiver' }
});

let tasks: ReturnType<typeof task>[];
let team: typeof assigned;

beforeEach(() => {
	tasks = [task('t1', 'Dresser les tables'), task('t2', 'Ouvrir le vin')];
	team = assigned;
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init?: RequestInit) => {
			if (init?.method === 'DELETE') {
				const gone = url.split('/').at(-1);
				tasks = tasks.filter(({ id }) => id !== gone);
				team = team.filter(({ userId }) => userId !== gone);
				return Response.json({});
			}
			if (url.endsWith('/tasks')) return Response.json({ tasks });
			if (url.endsWith('/events/dinner/staff')) return Response.json(team);
			if (url.includes('staff-roles')) return Response.json([]);
			return Response.json(people);
		})
	);
});
afterEach(() => vi.unstubAllGlobals());

const draw = (component: unknown, props: object = {}) => render(WithToasts, { component, ...props } as never);
const dinner = { data: { event: { id: 'dinner', timeZone: 'Europe/Paris' }, textMessages: false }, eventStaff: [] };

const PAGES: [string, () => unknown, string][] = [
	[
		'Événements',
		() =>
			draw(Events, {
				data: {
					events: [event('e1', 'Table d’hiver'), event('e2', 'Printemps')], servedKinds: {}, completeness: {},
					standings: { e1: { over: false, when: null, places: null }, e2: { over: false, when: null, places: null } },
					reservationCounts: {}, filter: 'all', sort: 'next'
				},
				form: null
			}),
		'Table d’hiver'
	],
	['Staff', () => draw(StaffTab, { textMessages: false }), 'Anna Lambert'],
	['Administrateurs', () => draw(AdminTab, { currentUserId: 'a' }), 'Bruno Lambert'],
	['Rôles', () => draw(RolesTab, { roles: [role('a', 'Accueil'), role('b', 'Bar')] }), 'Accueil'],
	['Talents', () => draw(TalentsTab, { talents: [talent('t1', 'Anna'), talent('t2', 'Nora')] }), 'Anna Blum'],
	['Catégories', () => draw(TalentCategoriesTab, { categories: [category('c1', 'Arts'), category('c2', 'Danse')] }), 'Arts'],
	['Emails envoyés', () => draw(Emails, sentEmails(sentEmail('a'), sentEmail('b', { reservation: '/admin/reservations/r1' }), failedEmail('c'))), 'Billet a'],
	[
		'Liste d’attente',
		() =>
			draw(Waitlist, {
				data: { lines: [line('s1', 'Table d’hiver', 'Alice', 'Bruno'), line('s2', 'Printemps', 'Chloé')], seatings: [], filters: { session: '', notified: '' } }
			}),
		'Alice'
	],
	['Journal technique des paiements', () => draw(PaymentLog, { data: { payments: [payment('p1', 'Alice Fontaine'), payment('p2', 'Bruno Lambert')] } }), 'Alice Fontaine'],
	['« Staff » of an Event', () => draw(Team, dinner), 'Anna Lambert'],
	['« Tâches » of an Event', () => draw(Tasks, dinner), 'Dresser les tables']
];

/** What a screen reader calls it. A `title` alone is a picture with a tooltip: not counted. */
function nameOf(element: Element): string {
	const by = element.getAttribute('aria-labelledby');
	if (by) return by.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
	const own = element.getAttribute('aria-label') ?? element.textContent ?? '';
	return (own.trim() || element.querySelector('img[alt]')?.getAttribute('alt') || '').replace(/\s+/g, ' ');
}
const controls = () => [...document.body.querySelectorAll('button, a[href], summary')];
const twice = (names: string[]) => names.filter((name, at) => names.indexOf(name) !== at);

describe.each(PAGES)('%s', (_page, open, first) => {
	/** jsdom draws both the table of a computer and the cards of a phone: each is read apart. */
	it.each([
		['a computer', true],
		['a phone', false]
	])('on %s has no button without a name, nor twice the same name', async (_size, wide) => {
		vi.stubGlobal('matchMedia', () => ({ matches: wide }));
		open();
		await waitFor(() => expect(screen.queryAllByText(first, { exact: false }).length).toBeGreaterThan(0));

		expect(controls().filter((control) => !nameOf(control))).toEqual([]);
		const table = (control: Element) => Boolean(control.closest('table'));
		expect(twice(controls().filter(table).map(nameOf))).toEqual([]);
		expect(twice(controls().filter((control) => !table(control)).map(nameOf))).toEqual([]);
	});
});

describe('the menu of a row', () => {
	beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));

	const menu = async (name: string) => screen.findByRole('button', { name: menuName(name) });

	it.each([
		['Talents', 'Anna Blum', ['Modifier', 'Supprimer']],
		['Catégories', 'Arts', ['Modifier', 'Supprimer']],
		['« Staff » of an Event', 'Anna Lambert', ['Ajuster les permissions', 'Retirer de l’événement']],
		['« Tâches » of an Event', 'Dresser les tables', ['Modifier', 'Supprimer']]
	])('in %s says its actions in words', async (page, name, words) => {
		PAGES.find(([title]) => title === page)![1]();
		await openMenu(await menu(name));
		expect(menuItems().map((item) => item.textContent!.trim())).toEqual(words);
	});

	it.each([
		['« Staff » of an Event', 'Anna Lambert', 'Retirer de l’événement', 'Retirer du Staff', 'Bruno Lambert'],
		['« Tâches » of an Event', 'Dresser les tables', 'Supprimer', 'Supprimer', 'Ouvrir le vin']
	])('in %s asks before it removes, then goes on to the next row', async (page, name, action, confirm, next) => {
		PAGES.find(([title]) => title === page)![1]();
		await choose(await menu(name), action);
		const asked = await screen.findByRole('dialog');
		await fireEvent.click(within(asked).getByRole('button', { name: confirm }));
		await waitFor(() => expect(screen.queryByRole('button', { name: menuName(name) })).toBeNull());
		await waitFor(async () => expect(await menu(next)).toHaveFocus());
	});

	it('in « Tâches » gives the keyboard back to the ⋮ when the window is left', async () => {
		draw(Tasks, dinner);
		const button = await menu('Ouvrir le vin');
		for (const action of ['Modifier', 'Supprimer']) {
			await choose(button, action);
			await fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Annuler' }));
			await waitFor(() => expect(button).toHaveFocus());
		}
	});
});

describe('Demandes', () => {
	const data = { demandes: [demande('d1', 'Zoé Martin')], inquiryType: '', status: '', search: '', period: '', from: '', to: '', linked: '', sort: '', filtered: false };

	it('has the sender’s name as a link, in the table and on the card', async () => {
		goto.mockClear();
		render(Demandes, { data: data as never });
		const links = screen.getAllByRole('link', { name: 'Zoé Martin' });
		expect(links.map((link) => link.getAttribute('href'))).toEqual(['/admin/demandes/d1', '/admin/demandes/d1']);
		// The router reads the click on the link; the row does not go there a second time.
		links[0].addEventListener('click', (click) => click.preventDefault(), { once: true });
		await fireEvent.click(links[0]);
		expect(goto).not.toHaveBeenCalled();
		await fireEvent.click(within(screen.getByRole('table')).getByText('d1@example.com'));
		expect(goto).toHaveBeenCalledWith('/admin/demandes/d1');
	});
});

/** A button or a link of the source with nothing in it that could be read. */
function unnamed(file: string): string[] {
	const source = readFileSync(file, 'utf8');
	const found: string[] = [];
	const says = (node: any): boolean => {
		if (node.type === 'Text') return node.data.trim() !== '';
		if (node.type === 'ExpressionTag' || node.type === 'RenderTag') return true;
		// A component may write words, unless it is one of the pictures.
		if (node.type === 'Component') return !pictures.has(node.name) || Boolean(node.fragment.nodes.some(says));
		if (node.type === 'SvelteComponent') return false;
		if (node.type === 'RegularElement' && node.name === 'img') return node.attributes.some((a: any) => a.name === 'alt');
		return ['fragment', 'consequent', 'alternate', 'body', 'pending', 'then', 'catch', 'fallback'].some((key) =>
			node[key]?.nodes.some(says)
		);
	};
	const pictures = new Set(
		[...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@lucide\/svelte["']/g)].flatMap((m) =>
			m[1].split(',').map((name) => name.trim().split(/\s+as\s+/).at(-1)!)
		)
	);
	const walk = (node: any) => {
		if (!node || typeof node !== 'object') return;
		if (Array.isArray(node)) return node.forEach(walk);
		const control =
			(node.type === 'RegularElement' && (node.name === 'button' || node.name === 'a')) ||
			// A picture named « …Close » (the panel that folds) is not a control.
			(node.type === 'Component' && !pictures.has(node.name) && /(Trigger|Close|SendButton)$/.test(node.name));
		if (control) {
			// Attributes that are spread bring the name of whoever draws the control.
			const named = node.attributes.some(
				(a: any) => a.type === 'SpreadAttribute' || a.name === 'aria-label' || a.name === 'aria-labelledby'
			);
			if (!named && !node.fragment.nodes.some(says)) found.push(`${file}:${source.slice(0, node.start).split('\n').length}`);
		}
		Object.values(node).forEach(walk);
	};
	walk(parse(source, { modern: true }).fragment);
	return found;
}

describe('no button of the Admin app is a picture without a name', () => {
	it('in any of its files', () => {
		const files = ['src/routes/(admin)', 'src/lib/components/admin', 'src/lib/components/ui'].flatMap((folder) =>
			readdirSync(folder, { recursive: true, encoding: 'utf8' })
				.filter((file) => file.endsWith('.svelte'))
				.map((file) => join(folder, file))
		);
		expect(files.length).toBeGreaterThan(50);
		expect(files.flatMap(unnamed)).toEqual([]);
	});
});

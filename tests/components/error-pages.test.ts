/**
 * What shows in place of a page that cannot open, on the three sites: what happened, in
 * plain words, and a way on. « Réessayer » moves nothing, and a page that the network kept
 * from opening opens by itself once it is back.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { locale, waitLocale } from 'svelte-i18n';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import AdminError from '../../src/routes/(admin)/+error.svelte';
import StaffError from '../../src/routes/(staff)/+error.svelte';
import LastError from '../../src/routes/+error.svelte';
import { setupI18n } from '../../src/lib/i18n/index.ts';
import { adminDarkMode } from '../../src/lib/stores/adminDarkMode.svelte.ts';
import { goto } from './app-navigation.ts';
import { page } from './app-state.ts';

const CLIENT = 'https://admin.germinalstudio.co/admin/clients/abc?page=2';
const TASKS = 'https://staff.germinalstudio.co/staff/taches';

const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const button = (name = 'Réessayer') => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
/** The line under the buttons, which keeps its place when it has nothing to say. */
const said = () => screen.getByRole('status').textContent?.trim();

/** The page at this address answers with this status. */
function failAt(address: string, status: number) {
	page.url = new URL(address);
	page.status = status;
	page.error = { message: 'Internal Error' };
}

/** The browser says that the network went, or that it is back. */
async function network(up: boolean) {
	vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(up);
	await fireEvent(window, new Event(up ? 'online' : 'offline'));
}

/** The next attempt lasts until it is told how it ends. */
function nextAttempt() {
	let end!: (opens: boolean) => void;
	goto.mockImplementationOnce(
		() =>
			new Promise<void>((resolve) => {
				end = (opens) => {
					if (opens) Object.assign(page, { status: 200, error: null });
					resolve();
				};
			})
	);
	return { end: (opens: boolean) => end(opens) };
}

beforeAll(async () => {
	setupI18n();
	await waitLocale();
});
beforeEach(async () => {
	vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
	await locale.set('fr');
});
afterEach(() => {
	Object.assign(page, { url: new URL('http://localhost/'), status: 200, error: null });
	vi.restoreAllMocks();
});

describe('in Admin and in the staff app, under their menu', () => {
	it('a page that is missing leads back to the dashboard, or to the Events', () => {
		failAt(CLIENT, 404);
		render(AdminError);
		expect(title()).toBe('Cette page n’existe pas ou plus');
		expect(screen.getByText('Le lien est peut-être ancien, ou ce qu’il montrait a été supprimé.')).toBeInTheDocument();
		expect(link('Retour au tableau de bord')).toHaveAttribute('href', '/admin');
		expect(document.title).toBe('Cette page n’existe pas ou plus | Germinal Admin');
		cleanup();

		failAt(TASKS, 404);
		render(StaffError);
		expect(title()).toBe('Cette page n’existe pas ou plus');
		// Not /staff alone, which may open the evening under way.
		expect(link('Retour à mes événements')).toHaveAttribute('href', '/staff?liste');
		expect(document.title).toBe('Cette page n’existe pas ou plus | Germinal Staff');
	});

	it('someone who is refused reads why, and who can help', () => {
		failAt(CLIENT, 403);
		render(AdminError);
		expect(title()).toBe('Vous n’avez pas accès à cette page');
		expect(screen.getByText('Demandez à un administrateur de vous y donner accès.')).toBeInTheDocument();
		cleanup();

		failAt('https://staff.germinalstudio.co/staff/events/e1', 403);
		render(StaffError);
		expect(title()).toBe('Vous n’êtes pas affecté·e à cet événement');
		expect(screen.getByText('Un administrateur peut vous y affecter.')).toBeInTheDocument();
		expect(link('Retour à mes événements')).toBeInTheDocument();
	});

	it('a session that has ended: signing in leads back to the same page', () => {
		failAt(CLIENT, 401);
		render(AdminError);
		expect(title()).toBe('Votre session a expiré');
		expect(screen.getByText('Votre dernière action n’a pas été enregistrée. Reconnectez-vous, puis recommencez.')).toBeInTheDocument();
		expect(link('Se connecter')).toHaveAttribute('href', '/admin/clients/abc?page=2');
		// Asked of the server, which leads to the login page: the app itself would only fail again.
		expect(link('Se connecter')).toHaveAttribute('data-sveltekit-reload');
		expect(screen.queryByRole('button')).toBeNull();
	});

	it('a page that breaks can be tried again, or left', () => {
		failAt(CLIENT, 500);
		render(AdminError);
		expect(title()).toBe('Un problème est survenu');
		expect(button()).toBeEnabled();
		expect(link('Retour au tableau de bord')).toHaveAttribute('href', '/admin');
	});

	it('never shows the words of the failure', () => {
		for (const status of [401, 403, 404, 500]) {
			failAt(CLIENT, status);
			render(AdminError);
			expect(document.body).not.toHaveTextContent(/Internal Error|\d{3}/);
			cleanup();
		}
	});
});

describe('« Réessayer »', () => {
	it('opens the same page again, and says when it still does not', async () => {
		failAt(CLIENT, 500);
		render(AdminError);
		// Its place is there before it speaks, and the button is as wide whatever it says.
		expect(said()).toBe('');
		expect(screen.getByRole('status')).toHaveClass('min-h-5');
		expect(button()).toHaveClass('min-w-32');

		const attempt = nextAttempt();
		await fireEvent.click(button());
		expect(goto).toHaveBeenCalledWith(CLIENT, { replace: true, refreshAll: true });
		expect(button('Un instant…')).toBeDisabled();
		expect(said()).toBe('');

		attempt.end(false);
		await waitFor(() => expect(said()).toBe('Toujours pas de réponse.'));
		expect(button()).toBeEnabled();

		// Tried once more, it does not go on saying so.
		const second = nextAttempt();
		await fireEvent.click(button());
		expect(said()).toBe('');
		second.end(true);
		await waitFor(() => expect(button()).toBeEnabled());
		expect(said()).toBe('');
	});

	it('the next page that fails starts afresh', async () => {
		failAt(CLIENT, 500);
		render(AdminError);
		await fireEvent.click(button());
		await waitFor(() => expect(said()).toBe('Toujours pas de réponse.'));
		cleanup();

		render(AdminError);
		await waitFor(() => expect(said()).toBe(''));
	});
});

describe('without a network', () => {
	beforeEach(() => network(false));

	it('says so, with no link to a page that would not open either', () => {
		failAt(TASKS, 500);
		render(StaffError);
		expect(title()).toBe('Pas de réseau');
		expect(screen.getByText('Cette page s’ouvrira quand il sera revenu.')).toBeInTheDocument();
		expect(button()).toBeEnabled();
		expect(screen.queryByRole('link')).toBeNull();
	});

	it('the page opens by itself once it is back: one attempt, though it is drawn twice', async () => {
		failAt(TASKS, 500);
		render(StaffError);
		render(StaffError);
		const attempt = nextAttempt();
		await network(true);
		expect(goto).toHaveBeenCalledTimes(1);
		expect(goto).toHaveBeenCalledWith(TASKS, { replace: true, refreshAll: true });
		// Both copies wait, and neither speaks of a failure meanwhile.
		expect(screen.getAllByRole('heading', { level: 1 }).map((h1) => h1.textContent)).toEqual(['Pas de réseau', 'Pas de réseau']);
		expect(screen.getAllByRole('button', { name: 'Un instant…' })).toHaveLength(2);

		attempt.end(false);
		await waitFor(() => expect(screen.getAllByText('Un problème est survenu')).toHaveLength(2));
		expect(screen.getAllByText('Toujours pas de réponse.')).toHaveLength(2);
	});

	it('a failure becomes « Pas de réseau » if the network goes meanwhile', async () => {
		vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
		failAt(TASKS, 500);
		render(StaffError);
		expect(title()).toBe('Un problème est survenu');
		await network(false);
		expect(title()).toBe('Pas de réseau');
	});

	it('a page that is missing is not asked for again', async () => {
		failAt(TASKS, 404);
		render(StaffError);
		await network(true);
		expect(goto).not.toHaveBeenCalled();
	});

	it('nothing is tried once the page has been left', async () => {
		failAt(TASKS, 500);
		render(StaffError);
		cleanup();
		await network(true);
		expect(goto).not.toHaveBeenCalled();
	});
});

describe('the last error page, which knows neither the app nor its menu', () => {
	it.each([
		['https://admin.germinalstudio.co/nulle-part', 'Admin', 'Retour au tableau de bord'],
		['https://staff.germinalstudio.co/nulle-part', 'Staff', 'Retour à mes événements'],
	])('at %s: the logo, then %s', (address, app, back) => {
		failAt(address, 404);
		render(LastError);
		expect(screen.getByRole('img', { name: 'Germinal' })).toBeInTheDocument();
		expect(screen.getByText(app, { exact: true })).toBeInTheDocument();
		expect(title()).toBe('Cette page n’existe pas ou plus');
		expect(link(back)).toBeInTheDocument();
		expect(screen.queryByRole('navigation')).toBeNull();
	});

	it('keeps the dark theme of the apps, and takes it away with itself', () => {
		adminDarkMode.set(true);
		failAt('https://staff.germinalstudio.co/staff/taches', 500);
		render(LastError);
		expect(document.documentElement).toHaveClass('dark');
		cleanup();
		expect(document.documentElement).not.toHaveClass('dark');
		adminDarkMode.set(false);

		render(LastError);
		expect(document.documentElement).not.toHaveClass('dark');
	});

	it('on the public site, speaks the language of the visitor, under the menu of the site', async () => {
		failAt('https://germinalstudio.co/events/ancien-lien', 404);
		render(LastError);
		expect(title()).toBe('Cette page n’existe pas, ou plus.');
		expect(link('Retour à l’accueil')).toHaveAttribute('href', '/');
		expect(document.title).toBe('Cette page n’existe pas, ou plus. | Germinal');
		expect(document.head.querySelector('meta[name=robots]')).toHaveAttribute('content', 'noindex');
		// Only the pages that are always there.
		const menu = within(screen.getAllByRole('navigation')[0]).getAllByRole('link');
		expect(new Set(menu.map((item) => item.getAttribute('href')))).toEqual(new Set(['/manifesto', '/events', '/contact']));

		await locale.set('en');
		await waitFor(() => expect(title()).toBe('This page does not exist, or no longer does.'));
		expect(link('Back to the home page')).toBeInTheDocument();
	});

	it.each([
		['/admin', 404],
		['/admin/events', 403],
		['/login', 404],
		['/events/x', 401],
	])('on the public site, %s says nothing of the Admin (%i)', (path, status) => {
		failAt(`https://germinalstudio.co${path}`, status);
		render(LastError);
		expect(title()).toBe('Cette page n’existe pas, ou plus.');
		expect(document.body).not.toHaveTextContent(/admin|staff|connecter|session/i);
	});

	it('on the public site too, a page that breaks can be tried again', async () => {
		failAt('https://germinalstudio.co/events/braises', 500);
		render(LastError);
		expect(title()).toBe('Un problème est survenu.');
		expect(link('Retour à l’accueil')).toHaveAttribute('href', '/');
		expect(said()).toBe('');
		expect(screen.getByRole('status')).toHaveClass('min-h-6');

		const attempt = nextAttempt();
		await fireEvent.click(button());
		expect(goto).toHaveBeenCalledWith('https://germinalstudio.co/events/braises', { replace: true, refreshAll: true });
		expect(button('Un instant…')).toBeDisabled();
		attempt.end(false);
		await waitFor(() => expect(said()).toBe('Toujours pas de réponse.'));
	});

	it('on the public site too, waits for the network', async () => {
		await network(false);
		failAt('https://germinalstudio.co/events/braises', 500);
		render(LastError);
		expect(title()).toBe('Pas de réseau.');
		expect(screen.queryByRole('link', { name: 'Retour à l’accueil' })).toBeNull();
		await network(true);
		expect(goto).toHaveBeenCalledTimes(1);
	});
});

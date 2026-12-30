import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { accept, answerWith, received, refuse } from './app-forms.ts';
import { leaveFor, refreshAll } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';
import { choose, FakeUpload, fakeUploads, file } from './fake-uploads.ts';

const seating = (id: string) => ({
	id,
	start: '19:30',
	end: '21:30',
	titleEn: null,
	titleFr: null,
	descriptionEn: null,
	descriptionFr: null,
	totalCapacity: 20,
	availableCapacity: 20,
	heldSeats: 0,
	capacityOverridden: false,
	published: true,
	allowWaitlist: false,
	badgeType: 'none',
	reservationCount: 0,
});

/** An Event as the page receives it: a dinner at 72 € on each of its days. */
const saved = (id: string, titleFr: string, visibility: 'draft' | 'public', dates: string[]) => ({
	event: { id, titleFr, visibility, timeZone: 'Europe/Paris', media: [] },
	days: dates.map((date) => ({ date, kinds: ['dinner'] })),
	schedule: dates.map((date) => ({ serviceId: `${id}-${date}`, date, kind: 'dinner', defaultDurationMinutes: 120, seatings: [seating(`${id}-${date}-19:30`)] })),
	pricing: {
		menus: [],
		services: dates.map((date) => ({
			serviceId: `${id}-${date}`,
			date,
			kind: 'dinner',
			menuId: null,
			drinkCardId: null,
			priceAmount: 7200 as number | null,
			seatingCount: 1,
			legacySeatings: [],
		})),
		currency: 'EUR',
	},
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
const panel = (tab: 'dates-seances' | 'tarifs') => within(document.getElementById(`panel-${tab}`)!);
const day = (name: RegExp, tab: 'dates-seances' | 'tarifs' = 'dates-seances') => panel(tab).getByRole('button', { name, hidden: true });
const pressDay = (name: RegExp) => fireEvent.click(day(name));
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

describe('« Menus & tarifs » of an Event, as its days change', () => {
	const NEW_DAY = /^mercredi 30 décembre/;
	type Posted = { days: { date: string }[]; pricing: { services: { serviceId: string; priceAmount: number | null }[] } };

	/** What the server received last under this name. */
	function posted<N extends keyof Posted>(name: N): Posted[N] | undefined {
		const form = received.findLast((sent) => sent.has(name));
		return form && JSON.parse(String(form.get(name)));
	}
	const priced = (pricing: Posted['pricing'] | undefined) =>
		Object.fromEntries(pricing?.services.map((service) => [service.serviceId, service.priceAmount]) ?? []);
	/** The meals of « Menus & tarifs », and the price that each would be saved at. */
	const prices = () => priced(JSON.parse(field('pricing').value));

	/** Opens an Event over a server that keeps the days and prices it accepts, and gives them back with the page's data. */
	function openKept(event: ReturnType<typeof saved>) {
		const show = open(event);
		refreshAll.mockImplementation(async () => {
			const dates = posted('days')?.map(({ date }) => date) ?? event.days.map(({ date }) => date);
			const next = saved(event.event.id, event.event.titleFr, event.event.visibility, dates);
			const given = priced(posted('pricing'));
			for (const service of next.pricing.services) {
				if (!event.days.some(({ date }) => date === service.date)) service.priceAmount = given[service.serviceId] ?? null;
			}
			await show(next);
		});
		return show;
	}

	/** The page looks at a form once the gesture is over, always before the Admin's next one. */
	const looked = () => new Promise((resolve) => setTimeout(resolve));
	async function press(target: HTMLElement) {
		await fireEvent.pointerDown(target);
		await fireEvent.click(target);
		await looked();
	}
	const bar = () => screen.findByRole('region', { name: 'Modifications en attente' });
	/** Gives a day a price of its own, in « Menus & tarifs ». */
	async function setPrice(name: RegExp, value: string) {
		await press(day(name, 'tarifs'));
		await press(panel('tarifs').getByRole('tab', { name: /^Dîner/, hidden: true }));
		const price = panel('tarifs').getByLabelText(/^Prix par personne/);
		await fireEvent.focusIn(price);
		await fireEvent.input(price, { target: { value } });
	}
	/** « Enregistrer », up to the question. */
	async function ask() {
		await press(within(await bar()).getByRole('button', { name: 'Enregistrer' }));
		return screen.findByRole('dialog', { name: 'Enregistrer les modifications ?' });
	}
	const saveAll = async () => press(within(await ask()).getByRole('button', { name: 'Enregistrer' }));
	/** « Abandonner les modifications », up to the question. */
	async function askDiscard() {
		await press(within(await bar()).getByRole('button', { name: 'Abandonner les modifications' }));
		return screen.findByRole('dialog', { name: 'Abandonner les modifications ?' });
	}
	async function discard() {
		await press(within(await askDiscard()).getByRole('button', { name: 'Abandonner' }));
		await waitFor(() => expect(screen.queryByRole('region', { name: 'Modifications en attente' })).toBeNull());
	}

	// jsdom lays nothing out, and a menu closes when its button is nowhere.
	let rects: ReturnType<typeof vi.spyOn>;
	beforeEach(() => {
		rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
		vi.stubGlobal('fetch', server.mockImplementation(async () => Response.json([])));
		received.length = 0;
		accept('Enregistré.');
	});
	afterEach(() => {
		rects.mockRestore();
		refreshAll.mockReset();
		vi.unstubAllGlobals();
	});

	it('says the price of a new day before it goes online, then saves the day and its price', async () => {
		openKept(original);
		await press(day(NEW_DAY));
		expect(await ask()).toHaveTextContent(
			'Onglets modifiés : Dates & séances Menus & tarifs Dîner du mercredi 30 décembre : 72,00 € par personne'
		);
		await saveAll();

		await waitFor(() => expect(received).toHaveLength(2));
		expect(received[0].has('days')).toBe(true);
		expect(posted('days')?.map(({ date }) => date)).toEqual(['2099-12-27', '2099-12-28', '2099-12-30']);
		// Under the id that the save of the day has just given it.
		expect(priced(posted('pricing'))).toEqual({
			'original-2099-12-27': 7200,
			'original-2099-12-28': 7200,
			'original-2099-12-30': 7200,
		});
		expect(await screen.findByRole('listitem', { name: /^Modifications enregistrées/ })).toHaveTextContent('visibles en ligne');
		expect(screen.queryByRole('region', { name: 'Modifications en attente' })).toBeNull();
	});

	it('lets the new day have a price of its own before anything is online', async () => {
		openKept(original);
		await press(day(NEW_DAY));
		await setPrice(NEW_DAY, '95');
		expect(received).toHaveLength(0);

		expect(await ask()).toHaveTextContent('Dîner du mercredi 30 décembre : 95,00 € par personne');
		await saveAll();
		await waitFor(() => expect(priced(posted('pricing'))).toMatchObject({ 'original-2099-12-28': 7200, 'original-2099-12-30': 9500 }));
	});

	it('keeps the price with a day that the server refuses, until both can go', async () => {
		openKept(original);
		await press(day(NEW_DAY));
		refuse('Ce jour est refusé.');
		await saveAll();
		await waitFor(async () =>
			expect(await bar()).toHaveTextContent('« Menus & tarifs » non enregistré : enregistrez d’abord « Dates & séances ».')
		);
		expect(received.map((form) => form.has('pricing'))).toEqual([false]);

		accept('Enregistré.');
		await saveAll();
		await waitFor(() => expect(priced(posted('pricing'))).toHaveProperty('original-2099-12-30', 7200));
	});

	it('names only « Dates & séances » when a day is taken away: its price goes with it', async () => {
		openKept(original);
		await press(day(/^Retirer le lundi 28 décembre/));
		expect(await ask()).toHaveTextContent('Onglet modifié : Dates & séances');
		await saveAll();
		await waitFor(() => expect(screen.queryByRole('region', { name: 'Modifications en attente' })).toBeNull());
		expect(received.map((form) => form.has('days'))).toEqual([true]);
		expect(prices()).toEqual({ 'original-2099-12-27': 7200 });
	});

	it('takes the new day out of both tabs with « Abandonner les modifications »', async () => {
		openKept(original);
		await press(day(NEW_DAY));
		expect(Object.values(prices())).toEqual([7200, 7200, 7200]);
		await discard();
		expect(days()).toEqual(['2099-12-27', '2099-12-28']);
		expect(prices()).toEqual({ 'original-2099-12-27': 7200, 'original-2099-12-28': 7200 });
	});

	it('asks before it drops the changes, by the names of their tabs, and drops nothing until then', async () => {
		openKept(original);
		await type('titleFr', 'Table de printemps');
		await press(dinner());
		await key(price(), '80');
		const question = await askDiscard();
		expect(question).toHaveTextContent(
			'Abandonner les modifications ? Essentiel, Menus & tarifs reviennent à la version en ligne.'
		);
		await press(within(question).getByRole('button', { name: 'Retour' }));
		expect(field('titleFr')).toHaveValue('Table de printemps');
		expect(await bar()).toHaveTextContent('2 onglets modifiés');

		await discard();
		expect(field('titleFr')).toHaveValue('Table d’hiver');
		expect(Object.values(prices())).toEqual([7200, 7200]);
		expect(received).toHaveLength(0);
	});

	/** The Event with its team: a cook and a waiter, and what the Brief says to the cook. */
	const briefed = (visibility: 'draft' | 'public') => {
		server.mockImplementation(async (url) =>
			Response.json(String(url).endsWith('/staff') ? ['Cuisine', 'Salle'].map((name) => ({ id: name, createdAt: LATER, user: { firstName: 'Ada', lastName: 'Roux' }, staffRole: { id: name, name, permissions: [] }, grantedPermissions: [], withdrawnPermissions: [] })) : [])
		);
		return { ...saved('briefed', 'Table d’hiver', visibility, ['2099-12-27']), staffBrief: { general: 'Portes à 18 h', roles: [{ staffRoleId: 'Cuisine', body: 'Pain au four' }] } };
	};
	/** What the bar says, in a word: the changes that wait. */
	const waiting = () => screen.queryByRole('region', { name: 'Modifications en attente' });
	async function openBrief() {
		await press(screen.getByRole('tab', { name: /^Brief/ }));
		return within(document.getElementById('panel-brief')!);
	}
	async function write(target: HTMLElement, value: string) {
		await fireEvent.focusIn(target);
		await fireEvent.input(target, { target: { value } });
		await looked();
	}

	it('holds the Brief in the bar on a published Event, and never says that it is online', async () => {
		openKept(briefed('public') as ReturnType<typeof saved>);
		const brief = await openBrief();
		const general = brief.getByLabelText('Brief général');
		await fireEvent.focusIn(general);
		// The roles come once the tab is open: that is not a change.
		const kitchen = await brief.findByLabelText(/Cuisine/);
		await looked();
		expect(kitchen).toHaveValue('Pain au four');
		expect(waiting()).toBeNull();

		await write(kitchen, 'Pain au four à 19 h');
		expect(await bar()).toHaveTextContent('1 onglet modifié, non enregistré Le Staff ne voit rien avant l’enregistrement.');
		const question = await ask();
		expect(question).toHaveTextContent('Onglet modifié : Brief');
		expect(question).not.toHaveTextContent('billet');
		accept('Brief enregistré.');
		await saveAll();
		expect(await screen.findByRole('listitem', { name: /^Modifications enregistrées/ })).toHaveTextContent(/^Modifications enregistrées$/);
		// The waiter's part, left alone, is not sent: nothing of someone else's is replaced.
		expect([...received[0].keys()]).toEqual(['general', 'role_Cuisine']);
		expect(waiting()).toBeNull();
	});

	it('asks before the text of the Brief is lost', async () => {
		openKept(briefed('public') as ReturnType<typeof saved>);
		const brief = await openBrief();
		await write(brief.getByLabelText('Brief général'), 'Portes à 19 h');
		expect(leaveFor('/admin/events')).toBe(false);
		expect(await screen.findByRole('dialog', { name: 'Quitter sans enregistrer ?' })).toBeVisible();
	});

	it('saves the Brief by itself on a draft, and lets the Admin go on writing', async () => {
		openKept(briefed('draft') as ReturnType<typeof saved>);
		const brief = await openBrief();
		const general = brief.getByLabelText('Brief général');
		await write(general, 'Portes à 19 h ');
		await fireEvent.focusOut(general);
		await waitFor(() => expect(received.map((form) => form.get('general'))).toEqual(['Portes à 19 h ']));
		expect(general).toBeEnabled();
		expect(general).toHaveValue('Portes à 19 h ');
	});

	const OPENED = '2099-01-10T16:00:00.000Z', LATER = '2099-01-10T16:47:00.000Z', LAST = '2099-01-10T17:00:00.000Z';
	/** The Event as saved at that moment, under that title. */
	const at = (updatedAt: string, titleFr = 'Table d’hiver', visibility: 'draft' | 'public' = 'public') => {
		const event = saved('original', titleFr, visibility, ['2099-12-27', '2099-12-28']);
		return { ...event, event: { ...event.event, updatedAt: new Date(updatedAt) } };
	};
	const answer = (data: object, status = 200) =>
		answerWith({ type: status === 200 ? 'success' : 'failure', status, location: '/', data } as Parameters<typeof answerWith>[0]);
	/** The change that each save said it knew. */
	const known = () => received.map((form) => form.get('knownChange'));
	const CHANGED = 'Cet événement a été modifié sur un autre écran le 10 janvier à 17 h 47.';

	it('asks before a save replaces what was changed on another screen, and keeps what was typed', async () => {
		openKept(at(OPENED));
		await type('titleFr', 'Table de printemps');
		await press(dinner());
		await key(price(), '80');
		answer({ outdated: LATER }, 409);
		await saveAll();

		const question = await screen.findByRole('dialog', { name: CHANGED.replace('17 h 47', '17\u00a0h\u00a047') });
		expect(question).toHaveTextContent(`${CHANGED} Enregistrer remplacera ces changements.`);
		// One tab was refused: the other was not even sent.
		expect(known()).toEqual([OPENED]);
		expect(screen.queryByRole('listitem', { name: 'Erreur' })).toBeNull();
		expect(field('titleFr')).toHaveValue('Table de printemps');
		// The other version opens beside this one, which keeps its changes.
		const other = within(question).getByRole('link', { name: 'Voir la version actuelle' });
		expect(other).toHaveAttribute('href', '/admin/events/original#essentiel');
		expect(other).toHaveAttribute('target', '_blank');

		answer({ success: 'Enregistré.' });
		await press(within(question).getByRole('button', { name: 'Enregistrer quand même' }));
		await waitFor(() => expect(waiting()).toBeNull());
		expect(known()[1]).toBe(LATER);
		expect(received[1].get('titleFr')).toBe('Table de printemps');
		expect(received[2].has('pricing')).toBe(true);
	});

	it('sees what a phone writes by itself in the field just saved, as when text is dictated', async () => {
		open(original);
		await type('titleFr', 'Table de printemps');
		answer({ success: 'Enregistré.' });
		await saveAll();
		await waitFor(() => expect(waiting()).toBeNull());
		// The field never lost the focus, and no key was pressed.
		await fireEvent(field('titleFr'), new InputEvent('beforeinput', { bubbles: true }));
		await fireEvent.input(field('titleFr'), { target: { value: 'Table de printemps, au jardin' } });
		await waitFor(() => expect(waiting()).not.toBeNull());
	});

	it('does not ask after a save, or a choice in « Publication », of its own', async () => {
		const show = open(at(OPENED));
		refreshAll.mockImplementation(async () => show(at(LATER, 'Table de printemps')));
		await type('titleFr', 'Table de printemps');
		answer({ success: 'Enregistré.', changed: { from: OPENED, to: LATER } });
		await saveAll();
		await waitFor(() => expect(waiting()).toBeNull());

		refreshAll.mockImplementation(async () => show(at(LAST, 'Table de printemps')));
		await key(venueCapacity(), '6');
		answer({ success: 'Publication enregistrée.', changed: { from: LATER, to: LAST } });
		await press(screen.getByRole('button', { name: 'Public' }));
		await press(await screen.findByRole('checkbox', { name: /À la une/ }));
		await waitFor(() => expect(received).toHaveLength(2));
		await looked();
		await saveAll();
		await waitFor(() => expect(received).toHaveLength(3));
		// The choice says nothing of what it knows: it is not held back.
		expect(known()).toEqual([OPENED, null, LAST]);
	});

	it('still asks when another screen’s change came in with the page’s own', async () => {
		const show = open(at(OPENED));
		await type('titleFr', 'Table de printemps');
		// A promo code was created here, say: the page data is read again.
		await show(at(LATER, 'Table d’automne'));
		await looked();
		expect(field('titleFr')).toHaveValue('Table de printemps');
		await saveAll();
		await waitFor(() => expect(known()).toEqual([OPENED]));
	});

	/** Someone leaves the page for another one, then comes back. */
	async function comeBack() {
		const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		state.mockRestore();
		document.dispatchEvent(new Event('visibilitychange'));
		await looked();
		await looked();
	}

	it('shows the Event as it is now to someone who comes back, without a word', async () => {
		const show = open(at(OPENED));
		await openBrief();
		refreshAll.mockImplementation(async () => {
			const next = at(LATER, 'Table d’automne', 'draft');
			next.pricing.services.forEach((service) => (service.priceAmount = 8000));
			await show(next);
		});
		await comeBack();
		await waitFor(() => expect(field('titleFr')).toHaveValue('Table d’automne'));
		expect(Object.values(prices())).toEqual([8000, 8000]);
		// The next choice in « Publication » must not bring the old one back.
		expect(screen.getByRole('button', { name: 'Brouillon' })).toBeVisible();
		expect(screen.queryAllByRole('listitem', { name: /enregistré|Erreur/ })).toEqual([]);
		expect(received).toHaveLength(0);
	});

	it('leaves the page alone when a change waits, and when the network drops', async () => {
		const show = open(at(OPENED));
		// As SvelteKit does: it asks for the data of the page, then shows what comes.
		history.replaceState(null, '', '/admin/events/original');
		const DATA = '/admin/events/original/__data.json';
		refreshAll.mockImplementation(async () => {
			await fetch(DATA);
			await show(at(LATER, 'Table d’automne'));
		});
		const timesRead = () => asked().filter((request) => request === `GET ${DATA}`).length;
		server.mockImplementation(async () => Promise.reject(new TypeError('no network')));
		await comeBack();
		server.mockImplementation(async () => new Response('Bad gateway', { status: 502 }));
		await comeBack();
		expect(timesRead()).toBe(2);
		expect(field('titleFr')).toHaveValue('Table d’hiver');

		server.mockImplementation(async () => Response.json([]));
		await type('titleFr', 'Table de printemps');
		await comeBack();
		expect(timesRead()).toBe(2);
		expect(field('titleFr')).toHaveValue('Table de printemps');

		// Once the text is as it was, the network back, the page follows again.
		await type('titleFr', 'Table d’hiver');
		await comeBack();
		await waitFor(() => expect(field('titleFr')).toHaveValue('Table d’automne'));
		expect(timesRead()).toBe(3);
	});

	it('keeps an hour being typed when the Event as it is now comes in', async () => {
		const show = open(at(OPENED));
		await press(panel('dates-seances').getByRole('tab', { name: /^Dîner/, hidden: true }));
		const hour = panel('dates-seances').getByLabelText<HTMLInputElement>('Séance de 19 h 30');
		hour.focus();
		await key(hour, '20:00');
		await show(at(LATER, 'Table d’automne'));
		await waitFor(() => expect(field('titleFr')).toHaveValue('Table d’automne'));
		expect(times()).toEqual(['20:00']);
		expect(await bar()).toHaveTextContent('1 onglet modifié');
	});

	it('saves by itself what waited, once a public Event is a draft again', async () => {
		const show = openKept(original);
		await type('titleFr', 'Table de printemps');
		await bar();
		await show({ ...original, event: { ...original.event, visibility: 'draft' } });
		await waitFor(() => expect(received.map((form) => form.get('titleFr'))).toEqual(['Table de printemps']), { timeout: 5000 });
		expect(await screen.findByText(/^Enregistré à l’instant/)).toBeVisible();
		expect(waiting()).toBeNull();
	});

	it('gives a day picked again the price it had, unless the changes were dropped between', async () => {
		openKept(original);
		await press(day(NEW_DAY));
		await setPrice(NEW_DAY, '95');
		await press(day(/^Retirer le mercredi 30 décembre/));
		expect(Object.values(prices())).toEqual([7200, 7200]);
		await press(day(NEW_DAY));
		expect(Object.values(prices())).toEqual([7200, 7200, 9500]);

		await setPrice(/^lundi 28 décembre/, '80');
		await press(day(/^Retirer le mercredi 30 décembre/));
		await press(day(/^Retirer le lundi 28 décembre/));
		await discard();
		expect(prices()).toEqual({ 'original-2099-12-27': 7200, 'original-2099-12-28': 7200 });
		await press(day(NEW_DAY));
		expect(Object.values(prices())).toEqual([7200, 7200, 7200]);
	});

	it('has a price to give to lunch as soon as it is served, and none once it is not', async () => {
		openKept(original);
		await press(panel('tarifs').getByRole('tab', { name: /^Déjeuner/, hidden: true }));
		await press(panel('dates-seances').getByRole('tab', { name: /^Déjeuner/, hidden: true }));
		expect(panel('tarifs').queryByLabelText(/^Prix par personne/)).toBeNull();
		const served = panel('dates-seances').getByRole('switch', { name: 'Déjeuner servi chaque jour', hidden: true });

		await press(served);
		expect(panel('tarifs').getByLabelText(/^Prix par personne/)).toHaveValue('');
		expect(Object.keys(prices())).toHaveLength(4);
		expect(await ask()).toHaveTextContent('2 déjeuners ajoutés : sans prix, donc pas réservables');

		await press(served);
		expect(panel('tarifs').queryByLabelText(/^Prix par personne/)).toBeNull();
		expect(Object.keys(prices())).toHaveLength(2);
	});

	const venueCapacity = () => document.getElementById('venue-capacity')!;
	const dinner = () => panel('tarifs').getByRole('tab', { name: /^Dîner/, hidden: true });
	const price = () => panel('tarifs').getByLabelText<HTMLInputElement>(/^Prix par personne/);
	const places = () => received.findLast((sent) => sent.has('venueCapacity'))?.get('venueCapacity');

	/** One key in a field that has the cursor, and nothing more. */
	async function key(target: HTMLElement, value: string) {
		await fireEvent.focusIn(target);
		await fireEvent.input(target, { target: { value } });
		await looked();
	}

	it('shows the bar at the first digit of a number, on a published Event', async () => {
		openKept(original);
		await key(venueCapacity(), '6');
		expect(await bar()).toHaveTextContent('1 onglet modifié');
	});

	it('shows the bar at the first digit of a price, on a published Event', async () => {
		openKept(original);
		await press(dinner());
		await key(price(), '725');
		expect(await bar()).toHaveTextContent('1 onglet modifié');
		expect(Object.values(prices())).toEqual([72500, 72500]);
	});

	it('saves one digit typed on a draft, the cursor still in its field', async () => {
		openKept(copy);
		await key(venueCapacity(), '6');
		await waitFor(() => expect(places()).toBe('6'), { timeout: 5000 });
	});

	it('leaves a price as it is typed until its field is left, and refuses what is none', async () => {
		openKept(original);
		await press(dinner());
		const field = price();
		await key(field, '72,');
		expect(field).toHaveValue('72,');
		await fireEvent.blur(field);
		expect(field).toHaveValue('72');

		await key(field, '72,5');
		await key(field, '72,50x');
		expect(screen.queryByText('Écrivez un montant, par exemple 72,50.')).toBeNull();
		await fireEvent.blur(field);
		expect(field).toHaveValue('72,50x');
		expect(screen.getByText('Écrivez un montant, par exemple 72,50.')).toBeInTheDocument();
		// Not « no price »: the server refuses it, should it ever be sent.
		expect(Object.values(prices())).toEqual([-1, -1]);
	});

	/** The times of the dinners, as they would be saved. */
	const times = () => JSON.parse(field('services').value)[0].seatings.map((seating: { start: string }) => seating.start);

	it('saves the hour typed in one go, the cursor never leaving its field', async () => {
		openKept(original);
		await press(panel('dates-seances').getByRole('tab', { name: /^Dîner/, hidden: true }));
		await press(panel('dates-seances').getByRole('button', { name: 'Séance', hidden: true }));
		const [first] = times();
		const second = times()[1];
		expect(first).toBe('19:30');
		const hour = panel('dates-seances').getByLabelText<HTMLInputElement>('Séance de 19 h 30');
		hour.focus();

		// What a browser gives while « 2200 » is typed: a whole time at each key.
		for (const value of ['02:30', '22:30', '22:00', '22:00']) await key(hour, value).then(() => fireEvent.change(hour));
		expect(document.activeElement).toBe(hour);
		expect(hour).toHaveValue('22:00');
		expect(times()).toEqual(['19:30', second]);

		hour.blur();
		await looked();
		expect(times()).toEqual([second, '22:00']);
		// The same field, gone to its place.
		expect(panel('dates-seances').getByLabelText('Séance de 22 h 00')).toBe(hour);
	});

	it('offers to save, on an Event online, an hour typed then « Enter »', async () => {
		openKept(original);
		await press(panel('dates-seances').getByRole('tab', { name: /^Dîner/, hidden: true }));
		const hour = panel('dates-seances').getByLabelText<HTMLInputElement>('Séance de 19 h 30');
		hour.focus();
		await key(hour, '20:00');
		expect(screen.queryByRole('region', { name: 'Modifications en attente' })).toBeNull();
		await fireEvent.keyDown(hour, { key: 'Enter' });
		await looked();
		expect(times()).toEqual(['20:00']);
		expect(await screen.findByRole('region', { name: 'Modifications en attente' })).toBeInTheDocument();
	});

	it('saves by itself, on a draft, an hour typed once its field is left', async () => {
		openKept(copy);
		await press(panel('dates-seances').getByRole('tab', { name: /^Dîner/, hidden: true }));
		const hour = panel('dates-seances').getByLabelText<HTMLInputElement>('Séance de 19 h 30');
		hour.focus();
		await key(hour, '20:00');
		hour.blur();
		await waitFor(() => expect(received.some((sent) => sent.has('services'))).toBe(true));
		expect(times()).toEqual(['20:00']);
	});

	it('saves an hour still being typed when the page is hidden or closed', async () => {
		openKept(copy);
		await press(panel('dates-seances').getByRole('tab', { name: /^Dîner/, hidden: true }));
		const hour = panel('dates-seances').getByLabelText<HTMLInputElement>('Séance de 19 h 30');
		hour.focus();
		await key(hour, '20:00');
		expect(received).toHaveLength(0);
		const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
		document.dispatchEvent(new Event('visibilitychange'));
		hidden.mockRestore();
		// At once: a page that closes waits for nothing.
		expect(times()).toEqual(['20:00']);
		await waitFor(() => expect(received.some((sent) => sent.has('services'))).toBe(true));
	});

	it('saves by itself, on a draft, a new day and then its price', async () => {
		openKept(copy);
		await press(day(/^mercredi 24 février/));
		await fireEvent.focusOut(day(/^mercredi 24 février/));
		await waitFor(() => expect(received).toHaveLength(2));
		expect(received[0].has('days')).toBe(true);
		expect(priced(posted('pricing'))).toEqual({ 'copy-2100-02-20': 7200, 'copy-2100-02-21': 7200, 'copy-2100-02-24': 7200 });
	});

	it('saves a day picked with the keyboard while the day before is being saved', async () => {
		openKept(copy);
		let answer!: () => void;
		answerWith(new Promise((resolve) => (answer = () => resolve({ type: 'success', status: 200, location: '/', data: {} }))));
		await press(day(/^mercredi 24 février/));
		await fireEvent.focusOut(day(/^mercredi 24 février/));
		await waitFor(() => expect(received).toHaveLength(1));

		await fireEvent.keyDown(day(/^jeudi 25 février/), { key: 'Enter' });
		await fireEvent.keyUp(day(/^jeudi 25 février/), { key: 'Enter' });
		await looked();
		accept('Enregistré.');
		answer();

		await waitFor(() => expect(priced(posted('pricing'))).toMatchObject({ 'copy-2100-02-24': 7200, 'copy-2100-02-25': 7200 }));
		expect(posted('days')?.map(({ date }) => date)).toEqual(['2100-02-20', '2100-02-21', '2100-02-24', '2100-02-25']);
	});

	it('keeps an hour typed when the page reads its data again', async () => {
		const show = open(original);
		await press(panel('dates-seances').getByRole('tab', { name: /^Dîner/, hidden: true }));
		const hour = panel('dates-seances').getByLabelText('Séance de 19 h 30');
		await fireEvent.focusIn(hour);
		await fireEvent.change(hour, { target: { value: '20:00' } });
		await fireEvent.blur(hour);

		// A promo code was created, say.
		await show(structuredClone(original));
		const starts = JSON.parse(field('services').value).map((service: { seatings: { start: string }[] }) => service.seatings[0].start);
		expect(starts).toEqual(['20:00', '20:00']);
	});

	it('shows the day that another screen has added, and keeps what had been typed here', async () => {
		const show = open(at(OPENED));
		await type('titleFr', 'Table de printemps');
		const { event } = at(LATER);
		await show({ ...saved('original', 'Table d’hiver', 'public', ['2099-12-27', '2099-12-28', '2099-12-30']), event });
		await looked();
		expect(days()).toEqual(['2099-12-27', '2099-12-28', '2099-12-30']);
		expect(prices()).toHaveProperty('original-2099-12-30', 7200);
		expect(field('titleFr')).toHaveValue('Table de printemps');
	});
});

describe('a photo of an Event on its way', () => {
	beforeEach(() => {
		fakeUploads();
		received.length = 0;
		answerWith({ type: 'success', location: '/', status: 200, data: { success: true } });
		server.mockImplementation(async () => Response.json([]));
		vi.stubGlobal('fetch', server);
		server.mockClear();
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const cover = () => document.querySelector('input[type="file"]')!;
	async function send() {
		await choose(cover(), file('a.jpg'));
		await waitFor(() => expect(FakeUpload.sent).toHaveLength(1));
	}

	it('is asked about before a Draft is left, which is not deleted as empty', async () => {
		open(copy);
		await send();
		expect(leaveFor('/admin/events')).toBe(false);
		await waitFor(() => expect(screen.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })).toBeVisible());
		expect(asked().filter((request) => request.includes('/leave'))).toEqual([]);
	});

	it('is kept by a Draft once it has arrived', async () => {
		open(copy);
		await send();
		FakeUpload.sent[0].arrive('m1');
		await waitFor(() => expect(received.map((sent) => sent.get('coverMediaId'))).toContain('m1'), { timeout: 5000 });
	}, 10_000);

	it('makes « Enregistrer » of a published Event wait', async () => {
		open(original);
		await type('titleFr', 'Table d’été');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled());
		await send();
		expect(await screen.findByRole('button', { name: 'Envoi de la photo…' })).toBeDisabled();
		FakeUpload.sent[0].arrive('m1');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled());
	});
});

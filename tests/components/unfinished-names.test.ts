/**
 * Names and programme lines half written: what the Ticket shows, and what the
 * editor does with them.
 */
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, cleanup, waitFor, within } from '@testing-library/svelte';
import { waitLocale, locale } from 'svelte-i18n';
import { setupI18n } from '../../src/lib/i18n/index.ts';
import Ticket from '../../src/routes/(public)/tickets/[token]/+page.svelte';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import WithToasts from './WithToasts.svelte';

const event = { id: 'e', titleEn: 'Embers', titleFr: 'Braises', timeZone: 'Europe/Paris' };
const data = {
	qrCode: 'data:image/png;base64,',
	reservation: {
		id: 'r',
		extras: [{ nameFr: 'Accord vins', nameEn: '', unitPrice: 2500, unit: 'per_person', quantity: 2 }],
		guestName: 'Alice',
		guestEmail: 'alice@example.com',
		quantity: 2,
		totalAmount: 15000,
		depositAmount: 15000,
		giftCardAmount: 0,
		balanceAmount: 0,
		currency: 'EUR',
		status: 'confirmed',
		createdAt: '2099-01-01T00:00:00Z',
		accessToken: 't',
		session: { titleEn: 'Dinner', titleFr: 'Dîner', startTime: '2099-03-12T19:00:00Z', endTime: '2099-03-12T22:00:00Z', event },
		refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] },
		payment: null,
	},
};

describe('the Ticket', () => {
	beforeAll(async () => {
		// The Ticket reveals its blocks on scroll: jsdom has nothing to ask.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		setupI18n();
		await waitLocale();
	});
	afterEach(cleanup);

	it.each(['en', 'fr'])('names the Extra in French when it has no English name (%s)', async (lang) => {
		await locale.set(lang);
		render(Ticket, { data } as never);
		expect(screen.getByText(/— Accord vins/)).toBeTruthy();
	});
});

const draft = {
	event: { id: 'e1', titleFr: 'Braises', visibility: 'draft', timeZone: 'Europe/Paris', media: [] },
	days: [],
	schedule: [],
	pricing: { menus: [], services: [], currency: 'EUR' },
	reservations: [],
	promoCodes: [],
	talents: [],
};

describe('the event editor, with a name or a line half written', () => {
	beforeEach(() => {
		vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json([])));
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	const panel = (tab: string) => within(document.getElementById(`panel-${tab}`)!);
	const draw = () => render(WithToasts, { component: EventPage, data: draft, form: null });
	const nameField = () => screen.queryByRole<HTMLInputElement>('textbox', { name: 'Nom du menu', hidden: true });

	it('opens « Créer un menu » on the name, and keeps the window on « Terminé » while it has none', async () => {
		draw();
		await fireEvent.click(panel('tarifs').getByRole('button', { name: 'Créer un menu', hidden: true }));
		await waitFor(() => expect(nameField()).toHaveFocus());

		await fireEvent.input(screen.getByRole('textbox', { name: 'Plat 1 de l’étape 1', hidden: true }), {
			target: { value: 'Huîtres' },
		});
		await fireEvent.click(screen.getByRole('button', { name: 'Terminé', hidden: true }));
		expect(screen.getByText('Le menu doit avoir un nom en français.')).toBeTruthy();
		expect(nameField()).toBeTruthy();

		await fireEvent.input(nameField()!, { target: { value: 'Menu du chef' } });
		expect(screen.queryByText('Le menu doit avoir un nom en français.')).toBeNull();
		await fireEvent.click(screen.getByRole('button', { name: 'Terminé', hidden: true }));
		await waitFor(() => expect(nameField()).toBeNull());
	});

	it('drops a new Menu left blank on « Terminé »', async () => {
		draw();
		await fireEvent.click(panel('tarifs').getByRole('button', { name: 'Créer un menu', hidden: true }));
		await fireEvent.click(await screen.findByRole('button', { name: 'Terminé', hidden: true }));
		await waitFor(() => expect(nameField()).toBeNull());
		expect(JSON.parse(document.querySelector<HTMLInputElement>('input[name="pricing"]')!.value).menus).toEqual([]);
	});

	it('would save a Collaborator named by hand and without a role', async () => {
		draw();
		const programme = panel('programme');
		await fireEvent.click(programme.getByRole('button', { name: '+ Ajouter un Collaborateur', hidden: true }));
		await fireEvent.change(programme.getByRole('combobox', { name: 'Collaborateur 1', hidden: true }), {
			target: { value: 'other' },
		});
		await fireEvent.input(programme.getByRole('textbox', { name: 'Nom du collaborateur 1', hidden: true }), {
			target: { value: 'Maison Dupont' },
		});
		const posted = document.querySelector<HTMLInputElement>('input[name="collaborators"]')!;
		expect(JSON.parse(posted.value)).toEqual([{ talentId: '', name: 'Maison Dupont', role: '', roleEn: '' }]);
	});

	it('leads from « À vérifier » to the field of each item', async () => {
		render(WithToasts, {
			component: EventPage,
			data: {
				...draft,
				event: { ...draft.event, collaborators: JSON.stringify([{ name: 'Maison Dupont', role: '' }]) },
				pricing: {
					...draft.pricing,
					menus: [{ id: 'm1', nameFr: 'Menu du chef', nameEn: '', courses: [], descriptionEn: null, descriptionFr: null }],
					extras: [{ id: 'x1', nameFr: 'Accord vins', nameEn: '', descriptionFr: null, descriptionEn: null, priceAmount: 100, unit: 'per_person', stock: null, active: true, booked: false, position: 0 }],
				},
				englishAuto: true,
			},
			form: null,
		});
		const goTo = async (item: RegExp) => {
			await fireEvent.click(screen.getByRole('button', { name: /à vérifier$/ }));
			await fireEvent.click(await screen.findByRole('button', { name: item }));
		};

		await goTo(/^Menu sans nom anglais · Menu du chef/);
		await waitFor(() => expect(screen.getByRole('textbox', { name: 'Nom du menu (anglais)', hidden: true })).toHaveFocus());
		await fireEvent.click(screen.getByRole('button', { name: 'Terminé', hidden: true }));

		await goTo(/^Supplément sans nom anglais · Accord vins/);
		await waitFor(() => expect(document.activeElement?.id).toMatch(/-extra-x1-nameEn$/));
		expect(document.activeElement?.closest('details')?.open).toBe(true);

		await goTo(/^Collaborateur sans rôle, absent du site · Maison Dupont/);
		await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Rôle du collaborateur 1', hidden: true })));
	});
});

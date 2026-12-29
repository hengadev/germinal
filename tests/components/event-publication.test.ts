import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EventPage from '../../src/routes/(admin)/admin/events/[id]/+page.svelte';
import { accept, answerWith, received, refuse, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import WithToasts from './WithToasts.svelte';
import { toastsShown } from './toasts.ts';

type Visibility = 'draft' | 'private' | 'public';

/** An Event with one dinner on the 27th and one on the 28th, and `booked` confirmed Reservations on each. */
function saved(visibility: Visibility, { booked = 0, spotlight = null as string | null, titleEn = 'Winter' } = {}) {
	const dates = ['2099-12-27', '2099-12-28'];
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
		heldSeats: booked,
		capacityOverridden: false,
		published: true,
		allowWaitlist: false,
		badgeType: 'none',
		reservationCount: booked,
	});
	return {
		event: { id: 'winter', titleFr: 'Table d’hiver', titleEn, visibility, timeZone: 'Europe/Paris', media: [] },
		days: dates.map((date) => ({ date, kinds: ['dinner'] })),
		schedule: dates.map((date) => ({ serviceId: date, date, kind: 'dinner', defaultDurationMinutes: 120, seatings: [seating(`s-${date}`)] })),
		sessions: dates.map((date) => ({ id: `s-${date}`, startTime: `${date}T18:30:00.000Z`, reservationCount: booked })),
		pricing: { menus: [], services: [], currency: 'EUR' },
		reservations: [],
		promoCodes: [],
		otherSpotlight: spotlight,
	};
}

const open = (data: unknown) => render(WithToasts, { component: EventPage, data, form: null });
const looked = () => new Promise((resolve) => setTimeout(resolve));
async function press(target: HTMLElement) {
	await fireEvent.pointerDown(target);
	target.focus();
	await fireEvent.click(target);
	await looked();
}
async function key(name: string) {
	await fireEvent.keyDown(document.activeElement!, { key: name });
	await looked();
}

const label = (name: 'Brouillon' | 'Privé' | 'Public' = 'Public') => screen.getByRole('button', { name });
/** The one of the title row; the other is the phone's, under the title. */
const publishButtons = () => screen.queryAllByRole('button', { name: 'Publier' });
/** Open, and past the focus that the menu gives itself. */
const menu = async () => {
	const shown = await screen.findByRole('dialog', { name: 'Publication' });
	await new Promise((resolve) => setTimeout(resolve, 50));
	return shown;
};
const choice = (name: 'Brouillon' | 'Privé' | 'Public') => screen.getByRole('radio', { name });
const posted = () => received.map((form) => Object.fromEntries(form));
const question = () => screen.findByRole('dialog', { name: 'Retirer cet événement du site ?' });

let rects: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
	// jsdom lays nothing out, and a menu closes when its button is nowhere.
	rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
	vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
	received.length = 0;
	update.mockClear();
	accept('Publication enregistrée.');
});
afterEach(() => {
	rects.mockRestore();
	refreshAll.mockReset();
	vi.unstubAllGlobals();
});

describe('« Publier » and the label', () => {
	it('gives a Draft the button and no arrow, and an Event online its label alone, with one', async () => {
		const { unmount } = open(saved('draft'));
		expect(publishButtons()).toHaveLength(2);
		expect(label('Brouillon').querySelector('.lucide-chevron-down')).toBeNull();
		expect(label('Brouillon')).toHaveAccessibleDescription('Ouvre le menu de publication');
		unmount();

		open(saved('public'));
		expect(publishButtons()).toHaveLength(0);
		expect(label().querySelector('.lucide-chevron-down')).not.toBeNull();
	});

	it('opens the same menu from « Publier », on the current choice, and gives the keyboard back to it', async () => {
		open(saved('draft'));
		await press(publishButtons()[0]);
		const shown = await menu();
		expect(choice('Brouillon')).toHaveFocus();
		expect(within(shown).getAllByRole('radio').map((radio) => radio.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
			'Brouillon Visible des seuls administrateurs. Sa page publique répond « introuvable ».',
			'Privé Accessible avec son lien, sans apparaître sur le site.',
			'Public Visible sur le site, et ouvert à tous.',
		]);
		await key('Escape');
		await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publication' })).toBeNull());
		expect(publishButtons()[0]).toHaveFocus();
	});

	it('moves with the arrows, Home, End and a letter, and saves nothing until a choice is taken', async () => {
		open(saved('public'));
		await press(label());
		await menu();
		expect(choice('Public')).toHaveFocus();
		for (const [pressed, name] of [
			['ArrowRight', 'Brouillon'],
			['ArrowLeft', 'Public'],
			['ArrowUp', 'Privé'],
			['ArrowDown', 'Public'],
			['Home', 'Brouillon'],
			['End', 'Public'],
			['p', 'Privé'],
			['p', 'Public'],
			['b', 'Brouillon'],
		] as const) {
			await key(pressed);
			expect(`${pressed}: ${document.activeElement?.getAttribute('aria-labelledby')?.split('-')[1]}`).toBe(
				`${pressed}: ${name === 'Brouillon' ? 'draft' : name === 'Privé' ? 'private' : 'public'}`
			);
		}
		expect(received).toHaveLength(0);
		expect(choice('Public')).toBeChecked();
		await key('Escape');
		await waitFor(() => expect(label()).toHaveFocus());
	});

	it('saves once per choice, and nothing for the current one', async () => {
		open(saved('public'));
		await press(label());
		await menu();
		await press(choice('Public'));
		await press(choice('Privé'));
		expect(posted()).toEqual([{ visibility: 'private', isSpotlight: 'false', isPortfolio: 'false' }]);
		expect(label('Privé')).toBeVisible();
	});

	it('sends the second of two choices once the first has its answer, and only the last', async () => {
		let answer!: (result: Parameters<typeof answerWith>[0]) => void;
		answerWith(new Promise((resolve) => (answer = resolve as typeof answer)));
		open(saved('public'));
		await press(label());
		await menu();
		await press(choice('Privé'));
		await press(choice('Public'));
		await press(choice('Brouillon'));
		expect(received).toHaveLength(1);

		accept('Publication enregistrée.');
		answer({ type: 'success', status: 200, location: '/', data: {} });
		await waitFor(() => expect(received).toHaveLength(2));
		expect(posted().map((form) => form.visibility)).toEqual(['private', 'draft']);
		await waitFor(() => expect(label('Brouillon')).toBeVisible());
	});

	it('puts the label back on what is saved when a choice fails', async () => {
		refuse('Échec de l’enregistrement de la publication.');
		open(saved('public'));
		await press(label());
		await menu();
		await press(choice('Privé'));
		await waitFor(() => expect(label()).toBeVisible());
		expect(choice('Public')).toBeChecked();
		expect(screen.getByRole('listitem', { name: 'Erreur' })).toHaveTextContent('Échec de l’enregistrement');
	});

	it('asks « Publier quand même » at the end of « À vérifier » of a Draft, through the same menu', async () => {
		open(saved('draft'));
		await press(screen.getByRole('button', { name: /à vérifier$/ }));
		const list = await screen.findByRole('dialog', { name: 'À vérifier' });
		await press(within(list).getByRole('button', { name: 'Publier quand même' }));
		await menu();
		await waitFor(() => expect(choice('Brouillon')).toHaveFocus());
		expect(received).toHaveLength(0);
	});

	it('closes the menu before asking to publish, and gives the keyboard back after Escape', async () => {
		open(saved('draft'));
		await press(publishButtons()[0]);
		await menu();
		await press(choice('Public'));
		const asked = await screen.findByRole('dialog', { name: 'Publier cet événement ?' });
		await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publication' })).toBeNull());
		await fireEvent.keyDown(asked, { key: 'Escape' });
		await waitFor(() => expect(publishButtons()[0]).toHaveFocus());
		expect(label('Brouillon')).toBeVisible();
		expect(received).toHaveLength(0);
	});

	it('puts the keyboard on the label once « Publier » has gone', async () => {
		const { rerender } = open(saved('draft'));
		refreshAll.mockImplementation(async () => {
			await rerender({ data: saved('public') });
		});
		await press(publishButtons()[1]);
		await menu();
		await press(choice('Public'));
		const asked = await screen.findByRole('dialog', { name: 'Publier cet événement ?' });
		await press(within(asked).getByRole('button', { name: 'Publier quand même' }));
		await waitFor(() => expect(publishButtons()).toHaveLength(0));
		await waitFor(() => expect(label()).toHaveFocus());
		expect(posted()).toEqual([{ visibility: 'public', isSpotlight: 'false', isPortfolio: 'false' }]);
	});

	it('says of a Draft that it is not online yet, once it says anything of saving', async () => {
		open(saved('draft'));
		expect(screen.queryByText('· pas encore en ligne')).toBeNull();
		const title = document.querySelector<HTMLInputElement>('[name="titleFr"]')!;
		await fireEvent.focusIn(title);
		await fireEvent.input(title, { target: { value: 'Table de printemps' } });
		expect(await screen.findByText('· pas encore en ligne')).toBeVisible();
	});
});

describe('taking an Event off the site', () => {
	async function chooseDraft() {
		await press(label());
		await menu();
		await press(choice('Brouillon'));
	}

	it('asks once, with the confirmed Reservations to come, and saves nothing if cancelled', async () => {
		open(saved('public', { booked: 3 }));
		await chooseDraft();
		const asked = await question();
		await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Publication' })).toBeNull());
		expect(asked).toHaveTextContent(
			'Sa page ne sera plus accessible. 6 réservations confirmées restent valables et personne n’est prévenu.'
		);
		await fireEvent.keyDown(asked, { key: 'Escape' });
		await waitFor(() => expect(label()).toHaveFocus());
		expect(received).toHaveLength(0);
	});

	it('posts the Draft and the number that was said', async () => {
		open(saved('public', { booked: 3 }));
		await chooseDraft();
		await press(within(await question()).getByRole('button', { name: 'Retirer du site' }));
		await waitFor(() => expect(label('Brouillon')).toBeVisible());
		expect(posted()).toEqual([{ visibility: 'draft', isSpotlight: 'false', isPortfolio: 'false', reservationsTold: '6' }]);
	});

	it('says it once: the editor would say it again above its tabs, and push them down', async () => {
		open(saved('public', { booked: 3 }));
		await chooseDraft();
		await press(within(await question()).getByRole('button', { name: 'Retirer du site' }));
		await waitFor(() => expect(refreshAll).toHaveBeenCalledTimes(1));
		expect(update).not.toHaveBeenCalled();
		expect(toastsShown()).toEqual([expect.stringContaining('Publication enregistrée.')]);
	});

	it('asks again with the number that the server gives when it has changed', async () => {
		answerWith({ type: 'failure', status: 409, location: '/', data: { error: 'Le nombre de réservations a changé.', reservations: 7 } });
		open(saved('public', { booked: 3 }));
		await chooseDraft();
		const asked = await question();
		await press(within(asked).getByRole('button', { name: 'Retirer du site' }));
		await waitFor(() => expect(asked).toHaveTextContent('7 réservations confirmées'));
		accept('Publication enregistrée.');
		await press(within(asked).getByRole('button', { name: 'Retirer du site' }));
		await waitFor(() => expect(received).toHaveLength(2));
		expect(posted()[1].reservationsTold).toBe('7');
	});

	it('asks when the server finds Reservations that the page did not know', async () => {
		answerWith({ type: 'failure', status: 409, location: '/', data: { error: 'Le nombre de réservations a changé.', reservations: 1 } });
		open(saved('public'));
		await chooseDraft();
		expect(await question()).toHaveTextContent('1 réservation confirmée reste valable');
		expect(screen.queryByRole('listitem', { name: 'Erreur' })).toBeNull();
		expect(posted()[0].reservationsTold).toBe('0');
	});

	it('asks nothing without Reservations, nor from Public to Privé', async () => {
		const { unmount } = open(saved('public'));
		await chooseDraft();
		await waitFor(() => expect(received).toHaveLength(1));
		unmount();

		open(saved('public', { booked: 3 }));
		await press(label());
		await menu();
		await press(choice('Privé'));
		await waitFor(() => expect(received).toHaveLength(2));
		expect(screen.queryByRole('dialog', { name: 'Retirer cet événement du site ?' })).toBeNull();
	});
});

describe('« À la une »', () => {
	it('names the Event it will replace', async () => {
		open(saved('public', { spotlight: 'Braises' }));
		await press(label());
		await menu();
		expect(screen.getByRole('checkbox', { name: /À la une/ })).toHaveAccessibleDescription('Remplacera Braises.');
	});

	it('says nothing when no other Event has the place', async () => {
		open(saved('public'));
		await press(label());
		await menu();
		expect(screen.queryByText(/^Remplacera/)).toBeNull();
	});
});

describe('the hour of a booked Seating', () => {
	const dayNamed = (name: RegExp) =>
		within(document.getElementById('panel-dates-seances')!).getByRole('button', { name, hidden: true });
	const times = () =>
		[...document.querySelectorAll<HTMLInputElement>('#panel-dates-seances input[type="time"]')];

	async function moveDinners() {
		await press(within(document.getElementById('panel-dates-seances')!).getByRole('tab', { name: /^Dîner/, hidden: true }));
		const field = times()[0];
		await fireEvent.focusIn(field);
		await fireEvent.input(field, { target: { value: '20:00' } });
		await fireEvent.change(field, { target: { value: '20:00' } });
		await fireEvent.blur(field);
		await fireEvent.focusOut(field);
		await looked();
		const bar = await screen.findByRole('region', { name: 'Modifications en attente' });
		await press(within(bar).getByRole('button', { name: 'Enregistrer' }));
		return screen.findByRole('dialog', { name: 'Enregistrer les modifications ?' });
	}

	it('shows on each day how many Reservations it has, in full for a screen reader', () => {
		open(saved('public', { booked: 6 }));
		expect(dayNamed(/27 décembre.*, 6 réservations$/)).toHaveTextContent('6 rés.');
	});

	it('says before « Enregistrer » how many Reservations of the moved Seatings change hour, each once', async () => {
		open(saved('public', { booked: 3 }));
		expect(await moveDinners()).toHaveTextContent('6 réservations confirmées changent d’heure. Aucun message ne leur est envoyé.');
	});

	it('says nothing of it when the Seatings have no Reservation', async () => {
		open(saved('public'));
		expect(await moveDinners()).not.toHaveTextContent('heure');
	});

	it('says the number again, and saves nothing yet, when the page read on « Enregistrer » gives another', async () => {
		const { rerender } = open(saved('public', { booked: 3 }));
		const asked = await moveDinners();
		refreshAll.mockImplementation(async () => {
			await rerender({ data: saved('public', { booked: 4 }) });
		});
		await press(within(asked).getByRole('button', { name: 'Enregistrer' }));
		await waitFor(() => expect(asked).toHaveTextContent('8 réservations confirmées'));
		expect(received).toHaveLength(0);
		await press(within(asked).getByRole('button', { name: 'Enregistrer' }));
		await waitFor(() => expect(received.length).toBeGreaterThan(0));
	});
});

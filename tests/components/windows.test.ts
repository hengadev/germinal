/** Windows and sheets: the keyboard stays in the one on top, and closing one by accident costs nothing. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { createRawSnippet, flushSync, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GiftCardsPage from '../../src/routes/(admin)/admin/cartes-cadeaux/+page.svelte';
import PromoCodes from '../../src/routes/(admin)/admin/events/[id]/PromoCodes.svelte';
import Tasks from '../../src/routes/(admin)/admin/events/[id]/Tasks.svelte';
import GiftCardSheet from '../../src/lib/components/staff/arrivees/GiftCardSheet.svelte';
import { closeGiftCard, openGiftCard } from '../../src/lib/components/staff/arrivees/gift-card-form.svelte.ts';
import Drawer from '../../src/lib/components/ui/Drawer.svelte';
import Modal from '../../src/lib/components/ui/Modal.svelte';
import { forgetKeptText } from '../../src/lib/utils/kept-text.svelte.ts';
import { answerWith } from './app-forms.ts';
import { page } from './app-state.ts';
import { pressTab } from './tab-key.ts';
import WithToasts from './WithToasts.svelte';

/** A window's content: a field, two radio buttons, what cannot be reached, a button. */
const content = (name: string) =>
	createRawSnippet(() => ({
		render: () => `<div>
			<input aria-label="${name} : premier">
			<input type="radio" name="${name}" aria-label="${name} : oui">
			<input type="radio" name="${name}" aria-label="${name} : non" checked>
			<input type="hidden"><button type="button" disabled>Grisé</button>
			<button type="button" tabindex="-1">À part</button>
			<div style="display: none"><button type="button">Caché</button></div>
			<button type="button">${name} : dernier</button>
		</div>`,
	}));
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name });
const press = (name: string) => fireEvent.click(button(name));

/** A link of the page behind the window, before it and after it in the document. */
function pageBehind() {
	const link = document.createElement('a');
	link.href = '/admin';
	link.textContent = 'Derrière';
	document.body.prepend(link);
	return link;
}

beforeEach(() => {
	forgetKeptText();
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(() => {
	cleanup();
	flushSync(closeGiftCard);
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.replaceChildren();
});

describe('a drawer pulled down by a finger', () => {
	const pull = async (from: number, to: number) => {
		const drawer = screen.getByRole('dialog');
		await fireEvent.touchStart(drawer, { touches: [{ clientY: from }] });
		await fireEvent.touchMove(drawer, { touches: [{ clientY: to }] });
		await fireEvent.touchEnd(drawer);
	};

	it('closes from its top, and only goes back up from lower', async () => {
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		screen.getByRole('dialog').scrollTop = 120;
		await pull(200, 400);
		expect(screen.getByRole('dialog')).toBeInTheDocument();

		screen.getByRole('dialog').scrollTop = 0;
		await pull(200, 400);
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('stays when a tap follows a gesture that the phone took away', async () => {
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		const drawer = screen.getByRole('dialog');
		await fireEvent.touchStart(drawer, { touches: [{ clientY: 200 }] });
		await fireEvent.touchMove(drawer, { touches: [{ clientY: 400 }] });
		await fireEvent.touchCancel(drawer);
		await fireEvent.touchStart(drawer, { touches: [{ clientY: 210 }] });
		await fireEvent.touchEnd(drawer);
		expect(drawer).toBeInTheDocument();
		expect(screen.getByRole('dialog')).toBe(drawer);
	});

	it('stays when the phone takes the gesture for itself', async () => {
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		const drawer = screen.getByRole('dialog');
		await fireEvent.touchStart(drawer, { touches: [{ clientY: 200 }] });
		await fireEvent.touchMove(drawer, { touches: [{ clientY: 400 }] });
		await fireEvent.touchCancel(drawer);
		await fireEvent.touchEnd(drawer);
		expect(screen.getByRole('dialog')).toBe(drawer);
	});

	it('goes by where it was when the finger landed, not when it left', async () => {
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		const drawer = screen.getByRole('dialog');
		drawer.scrollTop = 120;
		await fireEvent.touchStart(drawer, { touches: [{ clientY: 200 }] });
		drawer.scrollTop = 0;
		await fireEvent.touchMove(drawer, { touches: [{ clientY: 400 }] });
		await fireEvent.touchEnd(drawer);
		expect(screen.getByRole('dialog')).toBe(drawer);
	});

	it('leaves a field its own gesture, and closes from a button', async () => {
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		const pullFrom = async (element: HTMLElement) => {
			await fireEvent.touchStart(element, { touches: [{ clientY: 200 }] });
			await fireEvent.touchMove(element, { touches: [{ clientY: 400 }] });
			await fireEvent.touchEnd(element);
		};
		await pullFrom(field('Carte : premier'));
		expect(screen.getByRole('dialog')).toBeInTheDocument();
		await pullFrom(button('Carte : dernier'));
		expect(screen.queryByRole('dialog')).toBeNull();
	});

	it('does not take two fingers for a swipe', async () => {
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		const drawer = screen.getByRole('dialog');
		await fireEvent.touchStart(drawer, { touches: [{ clientY: 200 }] });
		await fireEvent.touchStart(drawer, { touches: [{ clientY: 200 }, { clientY: 300 }] });
		await fireEvent.touchMove(drawer, { touches: [{ clientY: 400 }, { clientY: 500 }] });
		await fireEvent.touchEnd(drawer, { touches: [{ clientY: 500 }] });
		await fireEvent.touchEnd(drawer);
		expect(screen.getByRole('dialog')).toBe(drawer);
	});

	it.each([
		['scrolls under the finger when it is taller than the screen lets it be', 900, 'pan-y'],
		['keeps the whole gesture when all of it is in sight', 598, 'none'],
	])('%s', async (_what, tall, touchAction) => {
		// jsdom does not know `touch-action`: what is asked of it is read instead.
		const styles = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
		vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(598);
		vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(tall);
		render(Drawer, { isOpen: true, children: content('Carte') });
		await tick();
		expect(styles.mock.calls.filter(([name]) => name === 'touch-action').at(-1)?.[1]).toBe(touchAction);
	});
});

describe.each([
	['a window', Modal],
	['a drawer', Drawer],
])('Tab in %s', (_, Window) => {
	it('goes from the last field to the first, and the other way with Shift', async () => {
		pageBehind();
		render(Window, { isOpen: true, children: content('Carte') });
		await tick();
		expect(screen.getByRole('dialog')).toHaveFocus();

		await pressTab({ shift: true });
		expect(button('Carte : dernier')).toHaveFocus();
		await pressTab();
		expect(field('Carte : premier')).toHaveFocus();
		await pressTab({ shift: true });
		expect(button('Carte : dernier')).toHaveFocus();
	});

	it('does not hold the keyboard once closed', async () => {
		const link = pageBehind();
		link.focus();
		const { rerender } = render(Window, { isOpen: true, children: content('Carte') });
		await rerender({ isOpen: false });
		expect(link).toHaveFocus();
		expect(await fireEvent.keyDown(link, { key: 'Tab' })).toBe(true);
	});
});

describe('Tab, with more than one window', () => {
	it('takes a group of radio buttons for one stop, at the end of a window', async () => {
		render(Modal, {
			isOpen: true,
			children: createRawSnippet(() => ({
				render: () => `<div><button type="button">Haut</button>
					<input type="radio" name="r" aria-label="oui" checked><input type="radio" name="r" aria-label="non"></div>`,
			})),
		});
		await tick();
		field('oui').focus();
		await pressTab();
		expect(button('Haut')).toHaveFocus();
		await pressTab({ shift: true });
		expect(field('oui')).toHaveFocus();
	});

	it('stays in the one on top, then in the one below once that is closed', async () => {
		render(Modal, { isOpen: true, children: content('Dessous') });
		const { rerender } = render(Modal, { isOpen: true, children: content('Dessus') });
		await tick();

		button('Dessus : dernier').focus();
		await pressTab();
		expect(field('Dessus : premier')).toHaveFocus();
		button('Dessous : dernier').focus();
		await pressTab();
		expect(field('Dessus : premier')).toHaveFocus();

		await rerender({ isOpen: false });
		button('Dessous : dernier').focus();
		await pressTab();
		expect(field('Dessous : premier')).toHaveFocus();
	});

	it('never goes to a window that is not displayed', async () => {
		render(Modal, { isOpen: true, children: content('Vue') });
		const put = document.createElement('div');
		put.style.display = 'none';
		document.body.append(put);
		render(Modal, { target: put, props: { isOpen: true, children: content('Rangée') } });
		await tick();

		button('Vue : dernier').focus();
		await pressTab();
		expect(field('Vue : premier')).toHaveFocus();
	});

	it('leaves the key to a calendar drawn outside the window', async () => {
		render(Modal, { isOpen: true, children: content('Dates') });
		await tick();
		const calendar = document.createElement('div');
		calendar.setAttribute('data-popover-content', '');
		const day = document.createElement('button');
		calendar.append(day);
		document.body.append(calendar);
		day.focus();

		expect(await fireEvent.keyDown(day, { key: 'Tab' })).toBe(true);
		expect(day).toHaveFocus();
	});
});

describe('« Émettre une carte »', () => {
	const open = async () => {
		render(WithToasts, { component: GiftCardsPage as never, data: { cards: [], search: '', status: '' }, form: null });
		await press('Émettre une carte');
	};
	const dialog = () => screen.getByRole('dialog', { name: 'Émettre une carte' });
	const values = () => [field('Montant (€)').value, field('Email du destinataire').value, field('Message (facultatif)').value];
	async function fill() {
		await fireEvent.input(field('Montant (€)'), { target: { value: '85,50' } });
		await fireEvent.input(field('Email du destinataire'), { target: { value: 'ines@example.com' } });
		await fireEvent.input(field('Message (facultatif)'), { target: { value: 'Joyeux anniversaire' } });
	}
	const typed = ['85,50', 'ines@example.com', 'Joyeux anniversaire'];

	it.each([
		['Escape', () => fireEvent.keyDown(dialog(), { key: 'Escape' })],
		['a click beside', () => fireEvent.click(dialog().previousElementSibling!)],
	])('keeps what was typed after %s', async (_, closeByAccident) => {
		await open();
		await fill();
		await closeByAccident();
		// The window drops its fields once it has faded out.
		await new Promise((done) => setTimeout(done, 250));
		await press('Émettre une carte');
		await waitFor(() => expect(values()).toEqual(typed));
	});

	it('is emptied by « Annuler »', async () => {
		await open();
		await fill();
		await press('Annuler');
		await press('Émettre une carte');
		expect(values()).toEqual(['', '', '']);
	});

	it('is emptied by a success, and not by a refusal', async () => {
		await open();
		await fill();
		const send = () => fireEvent.submit(field('Message (facultatif)').form!);
		answerWith({ type: 'failure', location: '/', status: 400, data: { issueError: 'Refusé' } });
		await send();
		await screen.findByText('Refusé');
		expect(values()).toEqual(typed);

		answerWith({ type: 'success', location: '/', status: 200, data: {} });
		await send();
		await waitFor(() => expect(values()).toEqual(['', '', '']));
	});
});

describe('a new promo code', () => {
	const open = (id: string) => render(WithToasts, { component: PromoCodes as never, data: { event: { id }, promoCodes: [] } });
	const name = () => field('Nom interne *');

	it('keeps its text for its event, until « Annuler »', async () => {
		open('dinner');
		await press('Nouveau code');
		await fireEvent.input(name(), { target: { value: 'Ouverture' } });
		await fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
		await press('Nouveau code');
		expect(name()).toHaveValue('Ouverture');

		await press('Annuler');
		await press('Nouveau code');
		expect(name()).toHaveValue('');
	});
});

describe('a task being edited', () => {
	const task = (id: string, title: string) => ({
		id,
		title,
		description: null,
		assignedTo: null,
		assignedToUser: null,
		dueDate: null,
		status: 'pending',
		priority: 'low',
	});
	let tasks: ReturnType<typeof task>[];
	const title = () => field('Titre *');
	const escape = () => fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
	const edit = async (name: string) => {
		const card = (await screen.findByText(name)).closest<HTMLElement>('.rounded-lg')!;
		await fireEvent.click(within(card).getByTitle('Modifier la tâche'));
	};

	beforeEach(async () => {
		tasks = [task('t1', 'Dresser les tables'), task('t2', 'Sortir les verres')];
		vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => Response.json(init?.method ? {} : { tasks })));
		render(WithToasts, { component: Tasks as never, data: { event: { id: 'dinner', timeZone: 'Europe/Paris' } }, eventStaff: [] });
	});

	it('keeps its text for that task only', async () => {
		await edit('Dresser les tables');
		await fireEvent.input(title(), { target: { value: 'Dresser six tables' } });
		await escape();

		await edit('Sortir les verres');
		expect(title()).toHaveValue('Sortir les verres');
		await escape();

		await edit('Dresser les tables');
		expect(title()).toHaveValue('Dresser six tables');
	});

	it.each(['Annuler', 'Enregistrer'])('starts from the saved task after « %s »', async (end) => {
		await edit('Dresser les tables');
		await fireEvent.input(title(), { target: { value: 'Dresser six tables' } });
		await fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: end }));
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

		await edit('Dresser les tables');
		expect(title()).toHaveValue('Dresser les tables');
	});
});

describe('« Régler avec une carte cadeau »', () => {
	const party = (reservationId: string) => ({ reservationId, guestName: 'Greta Olsen', seatingLabel: '19 h 00', currency: 'EUR', balance: 8500 });
	const open = (id = 'r1') => flushSync(() => openGiftCard(party(id)));
	const code = () => field('Code de la carte');
	const sheet = () => screen.getByRole('dialog', { name: 'Régler avec une carte cadeau' });
	const type = () => fireEvent.input(code(), { target: { value: 'GERM-AAAA-BBBB' } });
	/** Closes, and waits for the sheet to have gone. */
	async function closed(close: () => unknown) {
		await close();
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	}

	beforeEach(() => {
		render(WithToasts, { component: GiftCardSheet });
	});

	it('keeps Tab inside, from the sheet, its first and its last button', async () => {
		pageBehind();
		open();
		await tick();
		expect(sheet()).toHaveFocus();
		await pressTab({ shift: true });
		expect(button('Annuler')).toHaveFocus();
		await pressTab();
		expect(button('Fermer')).toHaveFocus();
		await pressTab({ shift: true });
		expect(button('Annuler')).toHaveFocus();
	});

	it.each([
		['Escape', () => fireEvent.keyDown(sheet(), { key: 'Escape' })],
		['a tap beside', () => fireEvent.click(sheet().previousElementSibling!)],
	])('keeps the code after %s, for that Reservation only', async (_, closeByAccident) => {
		open();
		await type();
		await closed(closeByAccident);

		open('r2');
		expect(code()).toHaveValue('');
		await closed(closeGiftCard);
		open();
		expect(code()).toHaveValue('GERM-AAAA-BBBB');
	});

	it('forgets the code with « Annuler »', async () => {
		open();
		await type();
		await closed(() => press('Annuler'));
		open();
		expect(code()).toHaveValue('');
	});

	it('forgets the code once the card has paid', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string) =>
				Response.json({
					type: 'success',
					status: 200,
					data: url.includes('validate')
						? { giftCardBalance: 10000 }
						: { giftCardSettlement: { applied: 8500, cardBalanceLeft: 1500, remainder: 0, settled: true } },
				})
			)
		);
		open();
		await type();
		await press('Vérifier');
		await fireEvent.click(await screen.findByRole('button', { name: 'Encaisser' }));
		await screen.findByText('Le solde est réglé.');
		await closed(closeGiftCard);
		open();
		expect(code()).toHaveValue('');
	});

	it('does not show the code to someone else who signs in on the tab', async () => {
		page.data = { user: { id: 'camille' } };
		open();
		await type();
		await closed(closeGiftCard);

		page.data = { user: { id: 'ines' } };
		open('r2');
		await closed(closeGiftCard);
		open();
		expect(code()).toHaveValue('');
		page.data = {};
	});

	it('forgets the code when the page is left, as at a sign-out', async () => {
		open();
		await type();
		await closed(closeGiftCard);
		window.dispatchEvent(new Event('pagehide'));
		open();
		expect(code()).toHaveValue('');
	});
});

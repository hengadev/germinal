import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartyCard from '../../src/lib/components/staff/arrivees/PartyCard.svelte';
import { giftCardForm, closeGiftCard } from '../../src/lib/components/staff/arrivees/gift-card-form.svelte.ts';
import { effectivePermissions } from '../../src/lib/staff/access.ts';
import { STAFF_PERMISSIONS, STARTING_STAFF_ROLES, type StaffPermission } from '../../src/lib/staff/permissions.ts';
import { accept, answerWith, received, refuse, update } from './app-forms.ts';
import { refreshAll } from './app-navigation.ts';
import { toastsShown } from './toasts.ts';
import { onlineState } from '../../src/lib/staff/offline/online-state.svelte.ts';
import WithToasts from './WithToasts.svelte';

const seating = (id: string, startTime: string, booked = 13) => ({ id, startTime, booked, totalCapacity: 24, parties: [] });

// The browser of the tests does not scroll.
Element.prototype.scrollIntoView ??= () => {};

/**
 * The line of Greta Olsen, at 19 h 00, for someone who has these permissions: opened on its
 * name, as a finger does, unless it is the closed line that is looked at.
 */
function drawCard(permissions: object, party: object = {}, { closed = false } = {}) {
	const drawn = drawLine(permissions, party);
	if (!closed) flushSync(() => drawn.container.querySelector<HTMLElement>('[data-party-open]')!.click());
	return drawn;
}
function drawLine(permissions: object, party: object) {
	return render(WithToasts, {
		component: PartyCard,
		party: { id: 'r1', guestName: 'Greta Olsen', quantity: 2, arrived: 0, balanceAmount: 13000, balanceSettledAt: null, currency: 'EUR', hasEmail: true, ...party },
		fields: { guestList: true, dietary: false, contact: false },
		timeZone: 'Europe/Paris',
		seatingLabel: '19 h 00',
		moveTargets: [seating('s2', '2026-12-25T20:15:00Z'), seating('s3', '2026-12-25T21:30:00Z', 26)],
		...permissions,
	});
}

/** The same card as the event page draws it for someone who holds these permissions. */
function drawFor(held: readonly StaffPermission[], party: object = {}, letsInByHand: object | null = null, look = {}) {
	const can = (permission: StaffPermission) => held.includes(permission);
	return drawCard(
		{
			fields: { guestList: can('guest_list'), dietary: can('dietary'), contact: can('contact') },
			canCheckIn: can('manual_check_in'),
			canCorrect: can('correct_mistake'),
			canSettle: can('settle_balance'),
			canMove: can('move'),
			canCancelRefund: can('cancel_refund'),
			canChangeParty: can('change_party'),
			seating: seating('s1', '2026-12-25T18:00:00Z'),
			letsInByHand,
		},
		{ guestPhone: can('contact') ? '+33 6 12 34 56 78' : undefined, ...party },
		look
	);
}
const role = (name: string) =>
	effectivePermissions({ kind: 'assignment', rolePermissions: STARTING_STAFF_ROLES.find((r) => r.name === name)!.permissions });

/** What the open line offers without opening its ⋮, in order: its name, which closes it, apart. */
const onCard = () =>
	[...screen.getByRole('article').querySelectorAll('button:not([data-party-open]), a')]
		.map((button) => button.textContent!.trim())
		.filter(Boolean);
/** Opens the ⋮, and says what is in it. */
async function inMenu() {
	const trigger = screen.getByRole('button', { name: 'Actions pour Greta Olsen' });
	await fireEvent.keyDown(trigger, { key: 'Enter' });
	return (await screen.findAllByRole('menuitem')).map((item) => item.textContent!.trim());
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('the card of a party, when an action is refused', () => {
	beforeEach(() => {
		// Without animations, which the browser of the tests does not have.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		received.length = 0;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('brings the choice of another time into sight, however low the card is', async () => {
		const shown = vi.spyOn(Element.prototype, 'scrollIntoView');
		drawCard({ canMove: true });
		await press('Déplacer Greta Olsen');
		expect(shown.mock.contexts[0]).toBe(screen.getByRole('button', { name: /^21\sh\s15/ }).closest('.scroll-mb-24'));
		expect(shown).toHaveBeenCalledWith({ block: 'nearest', behavior: 'auto' });
	});

	it('says why, even to someone who cannot let people in, and reads the list again', async () => {
		refuse('Le solde de cette réservation est déjà réglé.');
		drawCard({ canSettle: true });
		await press('Marquer réglé');

		// Next to the card and not in it: the list may have put it elsewhere.
		await waitFor(() => expect(toastsShown()).toEqual(['Le solde de cette réservation est déjà réglé.']));
		expect(screen.getByRole('listitem', { name: 'Greta Olsen' })).toBeVisible();
		expect(screen.getByRole('article')).not.toHaveTextContent('déjà réglé');
		expect(refreshAll).toHaveBeenCalledOnce();
	});

	it('leaves the choice of another time open, and closes it once the party is moved', async () => {
		refuse('Il ne reste que 1 place à 21 h 15.');
		drawCard({ canMove: true });
		await press('Déplacer Greta Olsen');
		await press(/^21\sh\s15/);
		await press('Déplacer');
		await waitFor(() => expect(toastsShown()).toEqual(['Il ne reste que 1 place à 21 h 15.']));

		accept('');
		await waitFor(() => expect(screen.getByRole('button', { name: /^22\sh\s30/ })).toBeEnabled());
		await press(/^22\sh\s30/);
		await press('Déplacer');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Déplacer Greta Olsen' })).toBeVisible());
		expect(received.map((form) => form.get('toSeatingId'))).toEqual(['s2', 's3']);
		expect(toastsShown().at(-1)).toBe('Greta Olsen est à 22\u00a0h\u00a030.');
	});

	it('stays, with the choice that was open, when nothing comes back', async () => {
		answerWith({ type: 'error', error: new TypeError('Failed to fetch') as never });
		drawCard({ canMove: true });
		await press('Déplacer Greta Olsen');
		await press(/^21\sh\s15/);
		await press('Déplacer');
		await waitFor(() => expect(toastsShown()).toEqual(['Pas de réseau. Réessayez dans un instant.']));

		expect(screen.getByRole('listitem', { name: 'Greta Olsen' })).toBeVisible();
		await waitFor(() => expect(screen.getByRole('button', { name: 'Déplacer' })).toBeEnabled());
		expect(screen.getByText(/^Déplacer Greta Olsen de 19 h 00 à 21 h 15 \?/)).toBeVisible();
		// SvelteKit would put an error page in place of the list.
		expect(update).not.toHaveBeenCalled();
		expect(refreshAll).not.toHaveBeenCalled();
	});

	it('has nothing to say when the action is accepted', async () => {
		accept('');
		drawCard({ canSettle: true });
		await press('Marquer réglé');
		await waitFor(() => expect(received).toHaveLength(1));

		expect(toastsShown()).toEqual([]);
		expect(refreshAll).not.toHaveBeenCalled();
	});
});

describe('what the card of a party says is left to pay', () => {
	const settledAt = new Date('2026-12-25T18:05:00Z');

	it('leaves out what a gift card paid at the door', () => {
		drawCard({ canSettle: true }, { giftCardPaidAtDoor: 3500 });
		expect(screen.getByText(/^Reste 95,00 € à encaisser$/)).toBeVisible();
		expect(screen.getByText(/^35,00 € réglés$/)).toBeVisible();
		expect(screen.getByRole('button', { name: 'Marquer réglé' })).toBeVisible();
	});

	it('asks for the difference only, after a party that had paid grew', () => {
		drawCard({ canSettle: true }, { balanceAmount: 34000, balanceSettledAmount: 25500 });
		expect(screen.getByText(/^Reste 85,00 € à encaisser$/)).toBeVisible();
		expect(screen.getByText(/^255,00 € réglés$/)).toBeVisible();
	});

	it('says one amount when nothing was paid on site', () => {
		drawCard({ canSettle: true }, { balanceAmount: 39000 });
		expect(screen.getByText(/^Reste à régler 390,00 €$/)).toBeVisible();
		expect(screen.queryByText(/réglés/)).toBeNull();
	});

	it('says it is settled once nothing is due', () => {
		drawCard({ canSettle: true }, { balanceSettledAmount: 13000, balanceSettledAt: settledAt, balanceSettledByName: 'Jean Porte' });
		expect(screen.getByText('Solde réglé')).toBeVisible();
		expect(screen.queryByText(/Reste à régler/)).toBeNull();
		expect(screen.queryByRole('button', { name: 'Marquer réglé' })).toBeNull();
	});
});

describe('what each starting role can do from the card', () => {
	beforeEach(() => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
	});
	afterEach(() => {
		flushSync(closeGiftCard);
		vi.unstubAllGlobals();
	});
	const settledAt = new Date('2026-12-25T18:05:00Z');
	const paidOnline = { balanceAmount: 0 };

	it('Responsable: lets in and settles on the card, the rest is in the ⋮', async () => {
		drawFor(role('Responsable'));
		expect(onCard()).toEqual(['Confirmer', 'Marquer réglé']);
		expect(await inMenu()).toEqual(['Déplacer', 'Carte cadeau', 'Appeler']);
		expect(screen.getByRole('menuitem', { name: 'Appeler' })).toHaveAttribute('href', 'tel:+33612345678');
	});

	it('Responsable: takes back an arrival and a settlement from the ⋮', async () => {
		drawFor(role('Responsable'), { arrived: 2, balanceSettledAmount: 13000, balanceSettledAt: settledAt });
		expect(onCard()).toEqual([]);
		expect(await inMenu()).toEqual(['Déplacer', 'Appeler', 'Annuler l’arrivée', 'Annuler le règlement']);
	});

	it('Porte: lets in by hand, and moves without opening a menu', () => {
		drawFor(role('Porte'));
		expect(onCard()).toEqual(['Confirmer', 'Déplacer']);
		expect(screen.queryByText(/^Sans billet/)).toBeNull();
	});

	it('Salle: settles, and is told who lets in without a ticket', () => {
		drawFor(role('Salle'), {}, { firstName: 'Camille', staffRoleName: 'Responsable' });
		expect(onCard()).toEqual(['Marquer réglé', 'Carte cadeau']);
		expect(screen.getByText('Sans billet : demandez à Camille (Responsable).')).toBeVisible();
	});

	it('Salle: is sent to an admin when nobody of the team can', () => {
		drawFor(role('Salle'));
		expect(screen.getByText('Sans billet : demandez à un administrateur.')).toBeVisible();
	});

	it('Salle: is told nothing about a party that is in', () => {
		drawFor(role('Salle'), { arrived: 2 });
		expect(screen.queryByText(/^Sans billet/)).toBeNull();
	});

	it.each(['Cuisine', 'Bar', 'Photographe'])('%s: does not see the guest list, so no card', (name) => {
		expect(role(name)).not.toContain('guest_list');
	});

	it('someone with every permission finds everything in the ⋮', async () => {
		drawFor(STAFF_PERMISSIONS, { arrived: 1, refundable: 4000 });
		expect(onCard()).toEqual(['Confirmer', 'Marquer réglé']);
		// The one still expected is the number offered.
		expect(screen.getByRole('spinbutton', { name: /^Combien entrent\s\?$/ })).toHaveValue(1);
		expect(await inMenu()).toEqual([
			'Modifier le nombre',
			'Rembourser sans annuler',
			'Déplacer',
			'Carte cadeau',
			'Appeler',
			'Annuler l’arrivée',
			'Annuler la réservation',
		]);
	});

	it.each<[string, StaffPermission[], object, string]>([
		['call', ['guest_list', 'contact'], {}, 'Appeler'],
		['take back an arrival', ['guest_list', 'correct_mistake'], { arrived: 2 }, 'Annuler l’arrivée'],
		['take back a settlement', ['guest_list', 'correct_mistake'], { balanceSettledAt: settledAt, balanceSettledAmount: 13000 }, 'Annuler'],
		['change the number', ['guest_list', 'change_party'], {}, 'Modifier le nombre'],
	])('someone who can only %s does it on the card', (_what, held, party, label) => {
		drawFor(held, party);
		expect(onCard()).toEqual([label]);
	});

	it.each([
		['everything paid online', paidOnline],
		['an offered booking', { isComp: true, balanceAmount: 0 }],
		['the rest paid with a gift card', { giftCardPaidAtDoor: 13000, balanceSettledAt: settledAt }],
	])('%s: letting in alone', async (_what, party) => {
		drawFor(role('Responsable'), party);
		expect(onCard()).toEqual(['Confirmer']);
		expect(screen.getByRole('article')).not.toHaveTextContent('€');
		expect(await inMenu()).not.toContain('Carte cadeau');
	});

	it.each(['Responsable', 'Porte', 'Salle'])('%s: on an Event paid online, a guest without a booking still has to pay', (name) => {
		const settles = role(name).includes('settle_balance');
		const drawn = drawFor(role(name), paidOnline);
		expect(screen.queryByRole('button', { name: 'Marquer réglé' })).toBeNull();
		drawn.unmount();
		drawFor(role(name), { origin: 'walk_in', balanceAmount: 17000, hasEmail: false });
		expect(screen.getByText(/^Reste à régler 170,00 €$/)).toBeVisible();
		expect(screen.queryAllByRole('button', { name: 'Marquer réglé' })).toHaveLength(settles ? 1 : 0);
	});

	it('opens the gift card, and the choice of an hour, from the ⋮', async () => {
		drawFor(role('Responsable'));
		await inMenu();
		await fireEvent.click(screen.getByRole('menuitem', { name: 'Carte cadeau' }));
		await waitFor(() => expect(giftCardForm.target).toMatchObject({ reservationId: 'r1', balance: 13000 }));
		await inMenu();
		await fireEvent.click(screen.getByRole('menuitem', { name: 'Déplacer' }));
		expect(await screen.findByRole('button', { name: /^21\sh\s15/ })).toBeVisible();
	});
});

describe('the line of a party, closed then open in place', () => {
	beforeEach(() => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		received.length = 0;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});
	const line = () => screen.getByRole('button', { name: 'Greta Olsen' });
	const known = { arrived: 1, quantity: 4, dietaryDeclared: true, visitNumber: 3, tags: ['Presse'] };

	it('says on one line how many, who, and what to know, with « Entrer » alone', () => {
		drawFor(role('Responsable'), known, null, { closed: true });
		expect(line()).toHaveAttribute('aria-expanded', 'false');
		expect(screen.getByRole('article')).toHaveTextContent(
			/^4\spersonnes Greta Olsen Reste à régler 130,00 € 1 \/ 4 arrivé Régime déclaré 3e visite Presse Entrer$/
		);
		expect(onCard()).toEqual(['Entrer']);
		expect(screen.getByRole('button', { name: 'Faire entrer Greta Olsen' })).toBeVisible();
	});

	it('says when the last of a party came in, and offers nothing more', () => {
		drawFor(role('Porte'), { arrived: 2, lastCheckInAt: new Date('2026-12-25T17:52:00Z') }, null, { closed: true });
		expect(screen.getByRole('article')).toHaveTextContent(/2 \/ 2 arrivés Dernière arrivée à 18\sh\s52$/);
		expect(screen.queryByRole('button', { name: 'Faire entrer Greta Olsen' })).toBeNull();
	});

	it('opens on « Entrer » with the keyboard on « Confirmer », and closes on its name', async () => {
		drawFor(role('Responsable'), {}, null, { closed: true });
		await press('Faire entrer Greta Olsen');
		expect(line()).toHaveAttribute('aria-expanded', 'true');
		await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmer' })).toHaveFocus());
		expect(screen.getByRole('spinbutton', { name: /^Combien entrent\s\?$/ })).toHaveValue(2);
		expect(screen.queryByRole('button', { name: 'Faire entrer Greta Olsen' })).toBeNull();

		await fireEvent.click(line());
		expect(line()).toHaveAttribute('aria-expanded', 'false');
		expect(screen.queryByRole('button', { name: 'Confirmer' })).toBeNull();
		expect(screen.getByRole('button', { name: 'Faire entrer Greta Olsen' })).toBeVisible();
	});

	it('closes once they are in', async () => {
		onlineState.online = true;
		answerWith({ type: 'success', status: 200, location: '/', data: { arrived: 1 } });
		drawFor(role('Responsable'), { quantity: 4 });
		await fireEvent.click(screen.getByRole('button', { name: 'Une personne de moins' }));
		await press('Confirmer');
		await waitFor(() => expect(line()).toHaveAttribute('aria-expanded', 'false'));
		expect(received.map((form) => form.get('guests'))).toEqual(['3']);
	});
});

describe('moving a party', () => {
	beforeEach(() => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		received.length = 0;
	});
	afterEach(() => {
		vi.unstubAllGlobals();
	});
	const moved = (email: string | null) =>
		answerWith({ type: 'success', status: 200, location: '/', data: { moved: true, email } });
	async function moveTo(time: RegExp) {
		await press('Déplacer Greta Olsen');
		await press(time);
	}

	it('says what is left at each hour', async () => {
		drawCard({ canMove: true });
		await press('Déplacer Greta Olsen');
		expect(screen.getByRole('button', { name: /^21\sh\s15 · 11 places libres$/ })).toBeVisible();
		expect(screen.getByRole('button', { name: /^22\sh\s30 · Complet, 2 personnes de trop$/ })).toBeVisible();
	});

	it('asks once, says that an email leaves, and sends nothing before', async () => {
		moved('sent');
		drawCard({ canMove: true });
		await moveTo(/^21\sh\s15/);
		expect(screen.getByText('Déplacer Greta Olsen de 19 h 00 à 21 h 15 ? Un email lui sera envoyé.')).toBeVisible();
		await press('Annuler');
		expect(received).toHaveLength(0);

		await press(/^21\sh\s15/);
		await press('Déplacer');
		await waitFor(() => expect(toastsShown()).toEqual(['Greta Olsen est à 21\u00a0h\u00a015. Email envoyé.']));
		expect(received).toHaveLength(1);
	});

	it('says when the email did not leave', async () => {
		moved('failed');
		drawCard({ canMove: true });
		await moveTo(/^21\sh\s15/);
		await press('Déplacer');
		await waitFor(() => expect(toastsShown()).toEqual(['Greta Olsen est à 21\u00a0h\u00a015. L’email n’est pas parti.']));
	});

	it('speaks of no email to someone who left no address', async () => {
		moved(null);
		drawCard({ canMove: true }, { hasEmail: false });
		await moveTo(/^21\sh\s15/);
		expect(screen.getByText('Déplacer Greta Olsen de 19 h 00 à 21 h 15 ?')).toBeVisible();
		await press('Déplacer');
		await waitFor(() => expect(toastsShown()).toEqual(['Greta Olsen est à 21\u00a0h\u00a015.']));
	});
});

describe('the minute after « Marquer réglé »', () => {
	const server = vi.fn<typeof fetch>();
	const settled = { balanceSettledAmount: 13000, balanceSettledAt: new Date('2026-12-25T18:05:00Z'), balanceSettledByName: 'Nora Lindqvist' };
	const undo = () => screen.queryByRole('button', { name: /^Annuler le règlement/ });
	const hint = () => screen.queryByText('· à annuler dans la minute');

	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
		vi.stubGlobal('fetch', server);
		server.mockReset();
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('« Annuler » goes away by itself, its place stays, and one timer serves every card', async () => {
		const cards = ['r1', 'r2'].map((reservationId) => drawFor(role('Salle'), { ...settled, reservationId, ownUndoLeft: 60_000 }));
		const buttons = screen.getAllByRole('button', { name: /^Annuler le règlement/ });
		expect(buttons).toHaveLength(2);
		expect(vi.getTimerCount()).toBe(1);

		await vi.advanceTimersByTimeAsync(59_000);
		for (const button of buttons) expect(button).not.toHaveClass('invisible');
		await vi.advanceTimersByTimeAsync(1_000);
		for (const button of buttons) expect(button).toHaveClass('invisible');
		for (const button of buttons) expect(button).toBeInTheDocument();
		expect(vi.getTimerCount()).toBe(0);
		cards.forEach((card) => card.unmount());
	});

	it('leaves no timer behind when the card goes first', async () => {
		const { unmount } = drawFor(role('Salle'), { ...settled, ownUndoLeft: 60_000 });
		// The click that opened the line leaves Svelte a timer of its own, gone at once.
		await vi.advanceTimersByTimeAsync(0);
		expect(vi.getTimerCount()).toBe(1);
		unmount();
		await vi.advanceTimersByTimeAsync(0);
		expect(vi.getTimerCount()).toBe(0);
	});

	it('is not offered to anyone else, who sees the state alone', () => {
		drawFor(role('Salle'), settled);
		expect(screen.getByText('Solde réglé')).toBeVisible();
		expect(undo()).toBeNull();
		expect(hint()).toBeNull();
	});

	it('sends the undo, and says why when the server finds it too late', async () => {
		server.mockResolvedValue(new Response(JSON.stringify({ type: 'failure', status: 422, data: { error: 'Plus d’une minute a passé.' } })));
		drawFor(role('Salle'), { ...settled, ownUndoLeft: 60_000 });
		await fireEvent.click(undo()!);
		await vi.advanceTimersByTimeAsync(0);
		expect(server.mock.calls[0][0]).toBe('?/undoSettleBalance');
		expect((server.mock.calls[0][1]!.body as FormData).get('reservationId')).toBe('r1');
		expect(toastsShown()).toEqual(['Plus d’une minute a passé.']);
	});
});

describe('the diet on the card', () => {
	it('is only said to have been declared, under the name, to who sees the guest list', () => {
		drawFor(role('Salle'), { dietaryDeclared: true }, null, { closed: true });
		const mark = screen.getByText('Régime déclaré');
		const due = screen.getByText(/Reste à régler/);
		expect(mark.parentElement).toBe(due.parentElement);
		// What is left to collect comes first: a narrow phone cuts the end of the line.
		expect(due.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
	});

	it('is its text, without the mark, to who may read it', () => {
		drawFor(role('Responsable'), { dietaryRequirements: 'Halal' });
		expect(screen.getByText('Halal', { exact: false })).toBeInTheDocument();
		expect(screen.queryByText('Régime déclaré')).toBeNull();
	});

	it('is absent for a Guest who declared nothing', () => {
		drawFor(role('Salle'), { dietaryDeclared: false });
		expect(screen.queryByText(/Régime/)).toBeNull();
	});
});

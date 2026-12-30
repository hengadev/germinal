import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartySizeChange from '../../src/lib/components/admin/PartySizeChange.svelte';
import PartySizeSheet from '../../src/lib/components/staff/arrivees/PartySizeSheet.svelte';
import { closePartySize, openPartySize } from '../../src/lib/components/staff/arrivees/party-size.svelte.ts';
import { update } from './app-forms.ts';
import WithToasts from './WithToasts.svelte';

const seatingStart = '2026-12-25T18:00:00Z';

/** The sheet of a party at 85,00 € a person, everything paid on site. */
function openSheet(quantity: number, paid: { balanceSettledAmount?: number; giftCardPaidAtDoor?: number; hasEmail?: boolean } = {}) {
	render(WithToasts, { component: PartySizeSheet });
	flushSync(() =>
		openPartySize({
			reservationId: 'r1',
			guestName: 'Greta Olsen',
			seatingLabel: '19 h 00',
			currency: 'EUR',
			quantity,
			total: quantity * 8500,
			balance: quantity * 8500,
			balanceSettledAmount: 0,
			giftCardPaidAtDoor: 0,
			depositPaid: 0,
			checkedIn: 0,
			isComp: false,
			availableCapacity: 10,
			refundPolicy: null,
			seatingStart,
			canRefund: false,
			...paid,
		})
	);
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** The lines under the number, as they are read: « Déjà réglé sur place 255,00 € ». */
const lines = () =>
	[...screen.getByText('Nouveau total').parentElement!.parentElement!.children].map((line) =>
		line.textContent!.replace(/\s+/g, ' ').trim()
	);

describe('« Modifier le nombre », once something was paid on site', () => {
	beforeEach(() => {
		// Without animations, which the browser of the tests does not have.
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
	});
	afterEach(() => {
		flushSync(closePartySize);
		vi.unstubAllGlobals();
	});

	it('says what to collect on top, before confirming', async () => {
		openSheet(3, { balanceSettledAmount: 25500 });
		await press('Une personne de plus');
		expect(lines()).toEqual(['Nouveau total 340,00 €', 'Déjà réglé sur place 255,00 €', 'À encaisser en plus 85,00 €']);
		expect(screen.getByRole('button', { name: 'Confirmer' })).toBeEnabled();
	});

	it('says what to give back on site', async () => {
		openSheet(4, { balanceSettledAmount: 34000 });
		await press('Une personne de moins');
		await press('Une personne de moins');
		expect(lines()).toEqual(['Nouveau total 170,00 €', 'Déjà réglé sur place 340,00 €', 'À rendre sur place 170,00 €']);
	});

	it('says what goes back on the gift card', async () => {
		openSheet(4, { giftCardPaidAtDoor: 34000 });
		await press('Une personne de moins');
		await press('Une personne de moins');
		expect(lines()).toEqual([
			'Nouveau total 170,00 €',
			'Déjà réglé sur place 340,00 €',
			'À recréditer sur la carte cadeau 170,00 €',
		]);
	});

	it('gives back on the gift card first, the rest on the terminal', async () => {
		openSheet(4, { balanceSettledAmount: 24000, giftCardPaidAtDoor: 10000 });
		await press('Une personne de moins');
		await press('Une personne de moins');
		expect(lines().slice(2)).toEqual(['À recréditer sur la carte cadeau 100,00 €', 'À rendre sur place 70,00 €']);
	});

	it('says that nothing more is due when what was paid is enough', async () => {
		openSheet(3, { balanceSettledAmount: 34000 });
		await press('Une personne de plus');
		expect(lines().slice(1)).toEqual(['Déjà réglé sur place 340,00 €', 'À encaisser en plus 0,00 €']);
	});

	it('keeps its usual line when nothing was paid', async () => {
		openSheet(3);
		await press('Une personne de plus');
		expect(lines()).toEqual(['Nouveau total 340,00 €', 'Reste à régler sur place 340,00 €']);
	});

	it('says the same in the admin', async () => {
		render(PartySizeChange, {
			reservation: {
				quantity: 3,
				totalAmount: 25500,
				balanceAmount: 25500,
				balanceSettledAmount: 25500,
				giftCardPaidAtDoor: 0,
				currency: 'EUR',
				status: 'confirmed',
				isComp: false,
			},
			party: {
				depositPaid: 0,
				checkedIn: 0,
				availableCapacity: 10,
				totalCapacity: 24,
				refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] },
				seatingStart,
			},
			onsuccess: () => {},
		});
		await press('Modifier le nombre');
		await press('Une personne de plus');
		expect(lines()).toEqual(['Nouveau total 340,00 €', 'Déjà réglé sur place 255,00 €', 'À encaisser en plus 85,00 €']);
	});
});

describe('« Modifier le nombre », once a gift card paid the Deposit', () => {
	beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
	afterEach(() => {
		flushSync(closePartySize);
		vi.unstubAllGlobals();
	});

	const deposit = (lost: boolean) => ({
		depositPaid: 6000,
		depositHeld: { giftCard: lost ? 0 : 6000, bankCard: 0, lost: lost ? 6000 : 0, giftCardRefusal: lost ? ('cancelled' as const) : null },
		refundPolicy: { type: 'rules' as const, tiers: [{ hoursBefore: 0, percent: 100 }], textFr: null, textEn: null },
		seatingStart: '2099-12-25T18:00:00Z',
	});
	const seats = { checkedIn: 0, availableCapacity: 10 };
	const owed = () => screen.queryByText(/à rendre autrement/);

	/** 6 people at 25,00 €, 60,00 € paid online: down to 1, 35,00 € is over-paid. */
	async function toOne(app: 'staff' | 'admin', lost: boolean) {
		if (app === 'staff') {
			render(WithToasts, { component: PartySizeSheet });
			flushSync(() =>
				openPartySize({
					reservationId: 'r1', guestName: 'Greta Olsen', seatingLabel: '19 h 00', currency: 'EUR', quantity: 6, total: 15000, balance: 9000,
					balanceSettledAmount: 0, giftCardPaidAtDoor: 0, isComp: false, canRefund: true, ...seats, ...deposit(lost),
				})
			);
		} else {
			render(PartySizeChange, {
				reservation: {
					quantity: 6, totalAmount: 15000, balanceAmount: 9000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, currency: 'EUR', status: 'confirmed', isComp: false,
				},
				party: { ...seats, totalCapacity: 20, ...deposit(lost) },
				onsuccess: vi.fn(),
			} as never);
			await press('Modifier le nombre');
		}
		for (let i = 0; i < 5; i++) await press('Une personne de moins');
	}
	const amount = () => screen.getByLabelText<HTMLInputElement>(/^Remboursement/);

	it.each(['staff', 'admin'] as const)('offers what is over-paid, as for a bank card (%s)', async (app) => {
		await toOne(app, false);
		expect(amount()).toHaveValue('35');
		expect(owed()).toBeNull();
	});

	it.each(['staff', 'admin'] as const)('says that a cancelled card takes nothing back, and keeps the place of it (%s)', async (app) => {
		await toOne(app, true);
		expect(owed()!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Carte cadeau annulée : 35,00 € à rendre autrement.');
		await fireEvent.input(amount(), { target: { value: '' } });
		expect(owed()).toHaveClass('invisible');
	});
});

describe('« Modifier le nombre » says that an email leaves', () => {
	const EMAIL = 'Un email sera envoyé.';
	beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
	afterEach(() => {
		flushSync(closePartySize);
		vi.unstubAllGlobals();
	});
	/** Read before it is pressed. */
	const isAboveConfirm = () =>
		Boolean(
			screen.getByText(EMAIL).compareDocumentPosition(screen.getByRole('button', { name: 'Confirmer' })) &
				Node.DOCUMENT_POSITION_FOLLOWING
		);

	it('above « Confirmer », in the staff app', () => {
		openSheet(3, { hasEmail: true });
		expect(isAboveConfirm()).toBe(true);
	});

	it('not for a guest who left no address', () => {
		openSheet(3, { hasEmail: false });
		expect(screen.queryByText(EMAIL)).toBeNull();
	});

	it.each([
		['greta@example.com', true],
		[null, false],
	])('in the admin, with the address %s', async (guestEmail, said) => {
		render(PartySizeChange, {
			reservation: {
				quantity: 3,
				totalAmount: 25500,
				balanceAmount: 25500,
				balanceSettledAmount: 0,
				giftCardPaidAtDoor: 0,
				currency: 'EUR',
				status: 'confirmed',
				isComp: false,
				guestEmail,
			},
			party: {
				depositPaid: 0,
				checkedIn: 0,
				availableCapacity: 10,
				totalCapacity: 24,
				refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] },
				seatingStart,
			},
			onsuccess: () => {},
		});
		await press('Modifier le nombre');
		expect(screen.queryByText(EMAIL) !== null && isAboveConfirm()).toBe(said);
	});
});

describe('« Modifier le nombre » says that the Extras do not follow', () => {
	beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
	afterEach(() => {
		flushSync(closePartySize);
		vi.unstubAllGlobals();
	});
	const extras = [{ nameFr: 'Accord mets et vins', quantity: 5 }];
	const LINE = 'Accord mets et vins : reste à 5.';
	const admin = (bought: typeof extras) =>
		render(PartySizeChange, {
			reservation: {
				quantity: 5, totalAmount: 60000, extrasAmount: 17500, extras: bought, balanceAmount: 60000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0,
				currency: 'EUR', status: 'confirmed', isComp: false,
			},
			party: { depositPaid: 0, checkedIn: 0, availableCapacity: 10, totalCapacity: 24, refundPolicy: { type: 'manual', textEn: null, textFr: null, tiers: [] }, seatingStart },
			onsuccess: () => {},
		});
	const staff = (bought: typeof extras) => {
		render(WithToasts, { component: PartySizeSheet });
		flushSync(() =>
			openPartySize({
				reservationId: 'r1', guestName: 'Greta Olsen', seatingLabel: '19 h 00', currency: 'EUR', quantity: 5, total: 60000, extrasTotal: 17500, extras: bought,
				balance: 60000, balanceSettledAmount: 0, giftCardPaidAtDoor: 0, depositPaid: 0, checkedIn: 0, isComp: false, availableCapacity: 10,
				refundPolicy: null, seatingStart, canRefund: false,
			})
		);
	};

	it('in the admin, once the number really changes', async () => {
		admin(extras);
		await press('Modifier le nombre');
		expect(screen.queryByText(LINE)).toBeNull();
		await press('Une personne de plus');
		expect(screen.getByText(LINE)).toBeVisible();
		await press('Une personne de moins');
		expect(screen.queryByText(LINE)).toBeNull();
	});

	it('in the staff app, once the number really changes', async () => {
		staff(extras);
		expect(screen.queryByText(LINE)).toBeNull();
		await press('Une personne de plus');
		expect(screen.getByText(LINE)).toBeVisible();
	});

	it('says nothing without an Extra bought', async () => {
		staff([]);
		await press('Une personne de plus');
		expect(screen.queryByText(/reste à/)).toBeNull();
	});
});

it('« Confirmer », in the staff app, keeps the page where it is: its tab, its meal and its hour', async () => {
	vi.stubGlobal('matchMedia', () => ({ matches: true }));
	openSheet(3);
	await press('Une personne de plus');
	await press('Confirmer');
	await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith({ navigate: false }));
	flushSync(closePartySize);
	vi.unstubAllGlobals();
});

describe('the sheet of « Modifier le nombre », the keyboard on nothing', () => {
	beforeEach(() => {
		vi.stubGlobal('matchMedia', () => ({ matches: true }));
	});
	afterEach(() => {
		flushSync(closePartySize);
		vi.unstubAllGlobals();
	});

	it('still closes on Escape', async () => {
		openSheet(2);
		const sheet = screen.getByRole('dialog');
		await waitFor(() => expect(document.activeElement).toBe(sheet));
		sheet.blur();
		await fireEvent.keyDown(document.body, { key: 'Escape' });
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
	});
});

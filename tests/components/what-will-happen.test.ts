/**
 * Before the last tap: what the sheets of the Staff app and the panel of the admin say will
 * happen to the money, to the booking and to the guest.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CancelRefundSheet from '../../src/lib/components/staff/arrivees/CancelRefundSheet.svelte';
import { closeCancelRefund, openCancelRefund, type CancelRefundTarget } from '../../src/lib/components/staff/arrivees/cancel-refund.svelte.ts';
import Booking from '../../src/routes/(admin)/admin/reservations/[id]/+page.svelte';
import { AROUND_A_BOOKING, CLIENT_NAME } from './booking-page.ts';
import type { GuestReach } from '../../src/lib/utils/guest-notice.ts';
import WithToasts from './WithToasts.svelte';

vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:,' } }));

/** What is on screen, whatever the kind of its spaces. */
const page = () => document.body.textContent!.replace(/\s+/g, ' ');

beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: true })));
afterEach(() => {
	cleanup();
	closeCancelRefund();
	vi.unstubAllGlobals();
});

const COLLECTED = 'Réglé sur place : 255,00 €. À rendre vous-même au client : l’app ne le fait pas.';
const ON_CARD = '35,00 € reviennent sur la carte cadeau utilisée sur place.';
const PAID_ON_SITE = { collected: 25500, door: { giftCard: 3500, lost: 0, giftCardRefusal: null } };
const NOTHING_ON_SITE = { collected: 0, door: undefined };

const WAYS: [GuestReach, string, string][] = [
	['email', 'Cette annulation est définitive. Un email sera envoyé au client.', 'La réservation reste valable. Le remboursement est définitif et le client reçoit un email.'],
	['sms', 'Cette annulation est définitive. Un SMS sera envoyé au client.', 'La réservation reste valable. Le remboursement est définitif et le client reçoit un SMS.'],
	['none', 'Cette annulation est définitive. Le client ne sera pas prévenu : appelez-le.', 'La réservation reste valable. Le remboursement est définitif. Le client ne sera pas prévenu : appelez-le.'],
];

function sheet(kind: 'cancel' | 'refund', changes: Partial<CancelRefundTarget> = {}) {
	render(WithToasts, { component: CancelRefundSheet });
	flushSync(() =>
		openCancelRefund(kind, {
			reservationId: 'r1', guestName: 'Greta Olsen', quantity: 2, seatingLabel: '19 h 30', paidOnline: 4000, refundable: 4000,
			suggested: 4000, currency: 'EUR', guestReach: 'email', collectedOnSite: 0, ...changes,
		})
	);
}

async function adminPanel(guestReach: GuestReach, { collected, door }: { collected: number; door: unknown }) {
	const seating = { name: 'Dinner', eventName: 'Winter table', startTime: '2026-12-20T18:30:00Z', endTime: '2026-12-20T21:30:00Z', event: { titleEn: 'Winter table', locationEn: 'Paris', timeZone: 'Europe/Paris' } };
	const reservation = {
		id: 'r1', accessToken: 'token', status: 'confirmed', isComp: false, quantity: 4, currency: 'EUR', guestName: 'Elio Conti', guestEmail: null, guestPhone: null,
		createdAt: '2026-12-08T10:00:00Z', totalAmount: 35500, depositAmount: 6500, balanceAmount: 29000, discountAmount: 0, balanceSettledAmount: collected,
		giftCardPaidAtDoor: door ? 3500 : 0, balanceSettledAt: null, balanceSettledByName: null, lastSettlement: { collected: 0, giftCard: 0 }, giftCardAmount: 0,
		giftCardRefunded: 0, giftCardOwedOtherwise: 0, giftCardOwedUpTo: 0, givenOtherwise: [], extras: [], checkIns: [], giftCardDoorRedemptions: [],
		payment: null, session: seating,
	};
	const party = {
		depositPaid: 6500, depositHeld: { giftCard: 0, bankCard: 6500, lost: 0, giftCardRefusal: null }, guestReach, doorCredit: door, checkedIn: 0,
		availableCapacity: 10, totalCapacity: 20, refundPolicy: null, seatingStart: seating.startTime,
	};
	const cancellation = {
		refundable: 6500, policyType: 'manual', policyTextFr: null, suggestedAmount: null, suggestedReasonFr: '', germinalAmount: 6500, germinalReasonFr: 'Tout est rendu.',
	};
	render(WithToasts, { component: Booking, data: { ...AROUND_A_BOOKING, reservation: { ...CLIENT_NAME, ...reservation }, party, cancellation, refundOwed: null } });
	await fireEvent.click(screen.getByRole('button', { name: 'Annuler la réservation' }));
}

describe.each(WAYS)('a guest told by %s', (reach, cancelling, refunding) => {
	it('is announced above the button that cancels, on the sheet', () => {
		sheet('cancel', { guestReach: reach });
		expect(screen.getByText(cancelling)).toBeVisible();
	});

	it('is announced by the refund sheet, which says that the booking stays', () => {
		sheet('refund', { guestReach: reach });
		expect(screen.getByText(refunding)).toBeVisible();
	});

	it('is announced above the button that cancels, in the admin', async () => {
		await adminPanel(reach, NOTHING_ON_SITE);
		expect(screen.getByText(cancelling)).toBeVisible();
	});
});

describe.each([
	['the sheet', async (paid: typeof PAID_ON_SITE | typeof NOTHING_ON_SITE) => sheet('cancel', { collectedOnSite: paid.collected, doorCredit: paid.door })],
	['the admin', async (paid: typeof PAID_ON_SITE | typeof NOTHING_ON_SITE) => adminPanel('email', paid)],
] as const)('cancelling on %s', (_where, draw) => {
	it('says what the terminal took and, apart, what goes back on the gift card', async () => {
		await draw(PAID_ON_SITE);
		expect(page()).toContain(COLLECTED);
		expect(page()).toContain(ON_CARD);
	});

	it('says neither when nothing was paid on site', async () => {
		await draw(NOTHING_ON_SITE);
		expect(page()).not.toContain('Réglé sur place');
		expect(page()).not.toContain('utilisée sur place');
	});
});

describe('a gift card that takes nothing back', () => {
	it('is said apart, in the words read afterwards', () => {
		sheet('cancel', { doorCredit: { giftCard: 0, lost: 3500, giftCardRefusal: 'expired' } });
		expect(page()).toContain('Carte cadeau expirée : 35,00 € à rendre autrement.');
		expect(page()).not.toContain('reviennent sur la carte cadeau');
	});

	it('does not promise a message when nothing leaves', () => {
		sheet('refund', { depositHeld: { giftCard: 0, bankCard: 0, lost: 4000, giftCardRefusal: 'expired' } });
		expect(screen.getByText('La réservation reste valable. Rien ne part d’ici : ce montant sera à rendre autrement, et le client n’est pas prévenu.')).toBeVisible();
	});
});

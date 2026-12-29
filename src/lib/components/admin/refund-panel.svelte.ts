import type { Problem } from '#lib/utils/sending.svelte.ts';

/**
 * What the refund panel of a Reservation holds. When something is owed, its page
 * has the panel at two places, one of them displayed: under the title on a phone,
 * among the actions on a computer. The amount being typed is the same in both,
 * and outlives a window that changes size.
 */
export const refundPanel = $state({
	reservationId: null as string | null,
	isOpen: false,
	/** What the Admin was shown on opening, sent with the amount: anything given back since is noticed. */
	status: '',
	refundable: 0,
	/** An alert was above the panel: one that comes later would push it down. */
	hadAlert: false,
	/** In major units: null when empty, NaN when it is no amount. */
	amount: null as number | null,
	submitting: false,
	/** Why the last try did nothing, or not everything. */
	problem: null as Problem | null
});

/** Open it on what is owed, or on what was typed there before it was closed. */
export function openRefundPanel(shown: {
	reservationId: string;
	status: string;
	refundable: number;
	/** In minor units; null when nobody owes anything: the amount is to choose. */
	owed: number | null;
}): void {
	const { reservationId, status, refundable, owed } = shown;
	const same =
		refundPanel.reservationId === reservationId && refundPanel.status === status && refundPanel.refundable === refundable;
	if (!same || refundPanel.amount === null || Number.isNaN(refundPanel.amount)) {
		refundPanel.amount = owed === null ? null : Math.min(owed, refundable) / 100;
	}
	Object.assign(refundPanel, { reservationId, status, refundable, hadAlert: owed !== null, problem: null, isOpen: true });
}

export function closeRefundPanel(): void {
	refundPanel.isOpen = false;
}

/** Once the money has left: the next opening starts from the new figures. */
export function forgetRefund(): void {
	Object.assign(refundPanel, { reservationId: null, isOpen: false, amount: null, problem: null });
}

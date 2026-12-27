/**
 * What was typed in « Suppléments » on the page of a Reservation. The admin
 * layout draws each page twice, for a phone and for a computer: the quantities
 * are the same in both, and are kept after a refusal.
 */
export const extrasForm = $state({
	reservationId: null as string | null,
	/** Only the fields that were touched: the others follow what is stored. */
	typed: {} as Record<string, number | null>,
	submitting: false,
	/** Why the last try did nothing. */
	error: null as string | null
});

export function typeExtra(reservationId: string, extraId: string, quantity: number | null): void {
	if (extrasForm.reservationId !== reservationId) Object.assign(extrasForm, { reservationId, typed: {} });
	extrasForm.typed[extraId] = quantity;
	extrasForm.error = null;
}

export function forgetExtras(): void {
	Object.assign(extrasForm, { reservationId: null, typed: {}, submitting: false, error: null });
}

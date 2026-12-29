import type { Problem } from '#lib/utils/sending.svelte.ts';

/** What was typed in « Suppléments » on the page of a Reservation, kept after a refusal. */
export const extrasForm = $state({
	reservationId: null as string | null,
	/** Only the fields that were touched: the others follow what is stored. */
	typed: {} as Record<string, number | null>,
	submitting: false,
	/** Why the last try did nothing. */
	problem: null as Problem | null
});

export function typeExtra(reservationId: string, extraId: string, quantity: number | null): void {
	if (extrasForm.reservationId !== reservationId) Object.assign(extrasForm, { reservationId, typed: {} });
	extrasForm.typed[extraId] = quantity;
	extrasForm.problem = null;
}

export function forgetExtras(): void {
	Object.assign(extrasForm, { reservationId: null, typed: {}, submitting: false, problem: null });
}

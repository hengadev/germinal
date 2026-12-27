/**
 * The answer to one of the forms of a party's card. After a refusal the list is read
 * again, because a colleague may have been faster. The reason goes in a message outside
 * of the card, which may then leave its place.
 */
import type { ActionResult } from '$app/forms';
import { refreshAll } from '$app/navigation';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';
import { requestFailure } from '#lib/staff/offline/request-failure.ts';

/**
 * For `update`: the page is read again where it is. Its address holds the tab, the meal and
 * the hour, which that of the form does not have: SvelteKit would leave for it, at the top of
 * the list, and Back would go through every arrival.
 */
export const HERE = { navigate: false };

export async function answered(
	toast: ToastState,
	guestName: string | undefined,
	result: ActionResult,
	update: (options: typeof HERE) => Promise<void>
): Promise<void> {
	const title = guestName ?? 'Réservation';
	const failure = requestFailure(result);
	if (failure) return toast.error(title, failure, 8000);
	await update(HERE);
	if (result.type !== 'failure') return;
	toast.error(title, result.data?.error ?? 'Une erreur est survenue.', 8000);
	await refreshAll();
}

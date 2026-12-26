/**
 * A form of the Staff app that comes back without a result. It must not go to `update()`:
 * SvelteKit would put an error page in place of the app, and the guest list, the scanner
 * and what was typed would go with it.
 */
import type { ActionResult } from '$app/forms';
import { markOffline } from './online-state.svelte.ts';

/**
 * What to say of a form that has no result, or null when the server has answered it. The
 * request may still have arrived: when doing it twice would cost something, say what to do
 * instead of trying again.
 */
export function requestFailure(result: ActionResult, advice = 'Réessayez dans un instant.'): string | null {
	if (result.type !== 'error') return null;
	// The status is the server's: without one, nothing came back at all.
	if (!result.status) markOffline();
	return `${result.status ? 'L’opération n’a pas abouti.' : 'Pas de réseau.'} ${advice}`;
}

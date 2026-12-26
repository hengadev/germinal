import { applyAction, deserialize, type ActionResult } from '$app/forms';

/**
 * Calls a form action by hand, as use:enhance does (header x-sveltekit-action):
 * the answer comes back without the page being loaded again. If the session has
 * ended, the login page opens, as it does for the forms that use:enhance sends.
 */
export async function callAction(action: string, body: FormData | URLSearchParams): Promise<ActionResult> {
	const response = await fetch(action, {
		method: 'POST',
		headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
		body
	});
	const result = deserialize(await response.text());
	if (result.type === 'redirect') await applyAction(result);
	return result;
}

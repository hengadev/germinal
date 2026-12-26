import { applyAction, deserialize, type ActionResult } from '$app/forms';

/**
 * Calls a form action by hand, as use:enhance does (header x-sveltekit-action):
 * the answer comes back without the page being loaded again. If the session has
 * ended, the login page opens, as it does for the forms that use:enhance sends.
 * Without an answer, the result is an error that has no status, as it is there; `signal`
 * gives up waiting for one, and what the server says afterwards is not read.
 */
export async function callAction(
	action: string,
	body: FormData | URLSearchParams,
	signal?: AbortSignal
): Promise<ActionResult> {
	let result: ActionResult;
	try {
		const response = await fetch(action, {
			method: 'POST',
			headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
			body,
			signal
		});
		result = deserialize(await response.text());
		if (result.type === 'error') result.status = response.status;
	} catch (error) {
		return { type: 'error', error: { status: 500, message: String(error) } };
	}
	if (result.type === 'redirect') await applyAction(result);
	return result;
}

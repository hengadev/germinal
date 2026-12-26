/**
 * Stands in for SvelteKit's `$app/forms` in the component tests: a form is
 * "sent" without a server, and gets the answer the test has prepared with
 * `accept` or `refuse`.
 */
import type { ActionResult, SubmitFunction } from '$app/forms';

let answer: ActionResult = { type: 'success', status: 200, location: '/' };

/** The forms that have reached the server: a test empties it before it starts. */
export const received: FormData[] = [];

/** From now on, the server accepts the forms and says `success`. */
export function accept(success: string) {
	answer = { type: 'success', status: 200, location: '/', data: { success } };
}

/** From now on, the server refuses the forms and gives `error` as the reason. */
export function refuse(error: string) {
	answer = { type: 'failure', status: 400, location: '/', data: { error } };
}

export function enhance(form: HTMLFormElement, submit?: SubmitFunction) {
	const send = async (event: SubmitEvent) => {
		event.preventDefault();
		const sent = {
			action: new URL(form.action, 'http://localhost'),
			formData: new FormData(form),
			formElement: form,
		};
		let cancelled = false;
		const onanswer = await submit?.({
			...sent,
			controller: new AbortController(),
			submitter: event.submitter,
			cancel: () => (cancelled = true),
		});
		if (cancelled) return;
		received.push(sent.formData);
		await onanswer?.({ ...sent, result: answer, update: async () => {} });
	};

	form.addEventListener('submit', send);
	return { destroy: () => form.removeEventListener('submit', send) };
}

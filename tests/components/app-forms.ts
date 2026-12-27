/**
 * Stands in for SvelteKit's `$app/forms` in the component tests: a form is
 * "sent" without a server, and gets the answer the test has prepared with
 * `accept` or `refuse`.
 */
import { vi } from 'vitest';
import type { ActionResult, SubmitFunction } from '$app/forms';

let answer: ActionResult | Promise<ActionResult> = { type: 'success', status: 200, location: '/' };

/** The forms that have reached the server: a test empties it before it starts. */
export const received: FormData[] = [];

/** From now on, the forms get this answer, at once or when the promise is kept. */
export function answerWith(next: ActionResult | Promise<ActionResult>) {
	answer = next;
}

/** From now on, the server accepts the forms and says `success`. */
export function accept(success: string) {
	answerWith({ type: 'success', status: 200, location: '/', data: { success } });
}

/** From now on, the server refuses the forms and gives `error` as the reason. */
export function refuse(error: string) {
	answerWith({ type: 'failure', status: 400, location: '/', data: { error } });
}

/** What the page was asked to do with an answer, a redirect to follow for instance. */
export const applyAction = vi.fn(async (_result: ActionResult) => {});

/** The same, for a page that leaves it to SvelteKit: a test says here what the page becomes. */
export const update = vi.fn(async () => {});

/** SvelteKit has a format of its own: here the answers of the server are plain JSON. */
export const deserialize = (text: string): ActionResult => JSON.parse(text);

export function enhance(form: HTMLFormElement, submit?: SubmitFunction) {
	const send = async (event: SubmitEvent) => {
		event.preventDefault();
		const sent = {
			// The button pressed may name the action, and adds its own field.
			action: new URL(
				event.submitter?.hasAttribute('formaction') ? (event.submitter as HTMLButtonElement).formAction : form.action,
				'http://localhost'
			),
			formData: new FormData(form, event.submitter),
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
		await onanswer?.({ ...sent, result: await answer, update });
	};

	form.addEventListener('submit', send);
	return { destroy: () => form.removeEventListener('submit', send) };
}

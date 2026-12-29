/**
 * One way to send a form of the admin, or a request of its own, and to say that it failed.
 * One click does one thing: until the answer comes, a second click or Enter sends nothing.
 * Without an answer the page stays, with what was typed: SvelteKit's `update()` would put an
 * error page in its place, and after a session that has ended, the login page.
 */
import { tick } from 'svelte';
import type { ActionResult, SubmitFunction } from '$app/forms';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';

/** What to do next, when nothing says whether the server has done it. */
interface Words {
	silence?: string;
	then: string;
}

const WORDS = {
	/** A form with text. */
	text: { then: 'Votre texte est toujours là : réessayez.' },
	/** A button alone, a switch, a choice. */
	button: { then: 'Réessayez.' },
	/** Creates something, or sends something to someone: twice is worse than not at all. */
	once: { then: 'Rechargez la page pour voir si c’est fait.' }
} satisfies Record<string, Words>;

/** The forms about money, and those that create an Event, have an advice of their own: what is
 * asked again is done once. */
export const again = (then = 'Réessayez dans un instant.'): Words => ({ silence: 'Pas de réseau.', then });

export type Says = keyof typeof WORDS | Words;

export interface Problem {
	text: string;
	/** The session has ended: the sentence goes with a link to the login page. */
	signIn?: boolean;
	/** The field that the server names: said under it. */
	field?: string;
}

/** The link of `Problem.signIn`: in a new tab, because this one holds what was typed. */
export const SIGN_IN = { label: 'Se connecter ↗', href: '/login' };

/** `status`: that of the answer, none when nothing came back. */
export function problemOf(status: number | undefined, says: Says): Problem {
	if (status === 401) {
		return { text: 'Votre session est terminée. Connectez-vous dans un nouvel onglet, puis réessayez.', signIn: true };
	}
	const { silence, then }: Words = typeof says === 'string' ? WORDS[says] : says;
	return { text: `${status ? 'L’opération n’a pas abouti.' : (silence ?? 'Pas de réponse du serveur.')} ${then}` };
}

/** The same, of a form that comes back without a result; null when the server has answered it. */
export function unanswered(result: ActionResult, says: Says): Problem | null {
	return result.type === 'error' ? problemOf(statusOf(result), says) : null;
}

const focused = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null);

function statusOf({ status, error }: Extract<ActionResult, { type: 'error' }>): number | undefined {
	if (status) return status;
	// A page in place of an answer (a proxy's 502) has its status on the error. SvelteKit writes
	// 500 there too when nothing came back, but not with the words of HTTP.
	return error?.status === 500 && error.message !== 'Internal Server Error' ? undefined : error?.status;
}

/** Said by a toast. */
export function toastProblem(toast: Pick<ToastState, 'error'>, { text, signIn }: Problem, title = 'Erreur') {
	toast.error(title, text, signIn ? SIGN_IN : undefined);
}

/** What the server gives back with an answer: each form knows its own. */
type Answer = Record<string, any>;
type Submission = Parameters<SubmitFunction>[0];

export interface Options {
	/** A function, when it depends on what the form holds. */
	says: Says | (() => Says);
	/** For an action without fields: said by an error toast, not in the page. */
	toast?: Pick<ToastState, 'error'>;
	/** What is said of a refusal without a reason. */
	refusal?: string;
	/** Where the reason of a refusal is, when it is not `error`. */
	reason?: (answer: Answer, status: number) => string | undefined;
	/** Before anything leaves: `false` sends nothing. */
	before?: (submission: Submission) => unknown;
	/** The server has done it, and the page is about to be read again: `false` leaves it as it is. */
	done?: (answer: Answer) => unknown;
	/** The page shows what was done. */
	after?: (answer: Answer) => unknown;
	/** It opens another page, which is about to come. */
	leaving?: (location: string) => void;
	/** Not done. `answer`: only when the server has refused. `true`: said there already. */
	failed?: (problem: Problem, answer?: Answer) => unknown;
	/** A tab of the event editor answers in its own way: none of the above then. */
	answered?: (result: ActionResult, form: HTMLFormElement) => unknown;
	/** Free again, whatever happened. */
	settled?: () => void;
	/** The page takes something of a refusal too, from its `form`. */
	inPage?: boolean;
	/** Refused without JavaScript: the page opens with the reason. */
	refused?: string;
	/** As SvelteKit's: `false` leaves the fields as they are after a success. */
	reset?: boolean;
}

export function sending(options: Options) {
	const { toast, refusal = 'Une erreur est survenue.', reason, before, done, after, leaving, failed, reset } = options;
	const says = () => (typeof options.says === 'function' ? options.says() : options.says);
	let busy = $state(false);
	let problem = $state.raw<Problem | null>(options.refused ? { text: options.refused } : null);

	async function fail(what: Problem, answer?: Answer) {
		if (failed && (await failed(what, answer)) === true) return;
		// Free as soon as it is said.
		busy = false;
		if (!toast) problem = what;
		else if (answer) toast.error('Erreur', what.text);
		else toastProblem(toast, what);
	}

	/** A button disabled while it worked has lost the keyboard. */
	async function free(pressed: HTMLElement | null) {
		busy = false;
		options.settled?.();
		await tick();
		if (pressed?.isConnected && document.activeElement === document.body) pressed.focus({ preventScroll: true });
	}

	const enhance: SubmitFunction = (submission) => {
		if (busy || before?.(submission) === false) return submission.cancel();
		busy = true;
		problem = null;
		const pressed = submission.submitter ?? focused();
		return async ({ result, update, formElement }) => {
			try {
				if (options.answered) {
					// Free first: a change made meanwhile is saved as soon as this one is told.
					busy = false;
					await options.answered(result, formElement);
				} else if (result.type === 'success') {
					const answer = result.data ?? {};
					// Without `navigate: false`, the page would lose its filters: SvelteKit would
					// open the form's own address.
					if ((await done?.(answer)) !== false) await update({ reset, navigate: false });
					await after?.(answer);
				} else if (result.type === 'redirect') {
					leaving?.(result.location);
					await update();
				} else if (result.type === 'failure') {
					const answer: Answer = result.data ?? {};
					const text = (reason ? reason(answer, result.status) : answer.error) || refusal;
					if (options.inPage) await update({ navigate: false });
					await fail({ text, field: answer.field }, answer);
				} else {
					await fail(problemOf(statusOf(result), says()));
				}
			} finally {
				await free(pressed);
			}
		};
	};

	/** The same with `fetch`. `then` is given what the server answered, once it is done. */
	async function request<T = Answer>(url: string, init: RequestInit, then: (answer: T) => unknown) {
		if (busy) return;
		busy = true;
		problem = null;
		const pressed = focused();
		try {
			const response = await fetch(url, init).catch(() => null);
			const answer = await response?.json().catch(() => undefined);
			// A public Wi-Fi answers « ok » with a page of its own: nothing came from the server.
			if (response?.ok && answer !== undefined) {
				await then(answer);
				return;
			}
			const status = response?.ok ? undefined : response?.status;
			// Beyond 500, the reason is written for whoever reads the logs.
			const text = status && answer && (reason ? reason(answer, status) : status < 500 ? answer.error : undefined);
			if (text && status !== 401) await fail({ text, field: answer.field }, answer);
			else await fail(problemOf(status, says()));
		} finally {
			await free(pressed);
		}
	}

	return {
		/** For `use:enhance`. */
		enhance,
		request,
		/** On its way: the button is blocked, and says what it does. */
		get busy() {
			return busy;
		},
		/** Why the last try did nothing, for `SendProblem`; until the next one. */
		get problem() {
			return problem?.field ? null : problem;
		},
		/** The same, about a field that the server names. */
		refusedAt: (field: string) => (problem?.field === field ? problem.text : ''),
		/** For `FieldRefusal`: a new one at each try, even with the same words. */
		refusalAt: (field: string) => (problem?.field === field ? problem : null),
		/** A field refused before anything leaves. */
		refuse(field: string, text: string) {
			problem = { field, text };
		},
		clear() {
			problem = null;
		}
	};
}

/**
 * Signing out of the Staff app, for all the buttons that do it. The arrivals waiting leave
 * first; when they cannot, the person is asked (see `SignOutSheet.svelte`). Those of another
 * account stay on the phone, and leave when that person signs in.
 */
import type { ToastState } from '#lib/components/toast/state.svelte.ts';
import { forgetEventView } from '../event-view.svelte.ts';
import { forgetArrival, getOwnArrivals, queueState } from './arrival-queue.svelte.ts';
import { sayNoNetwork, serverAnswers } from './pages.ts';
import { sendWaitingArrivals } from './send-arrivals.ts';
import type { ArrivalEntry } from './replay.ts';
import { closeCopy } from './snapshot-store.ts';

/** How long the last sending may take: whoever signs out is leaving. */
const LAST_SENDING_MS = 5_000;

export const signingOut = $state({
	/** The arrivals that would be lost, once this has to be asked. */
	lost: 0,
	/** « Se déconnecter quand même » has been tapped, and the server not heard yet. */
	leaving: false,
	/** Why that did not sign out. */
	failure: null as string | null
});

let busy = false;
let lost: ArrivalEntry[] = [];
let submit: () => void = () => {};

/** Undefined when `work` takes longer than `ms`, or fails: neither may keep someone signed in. */
const within = <T>(work: Promise<T>, ms: number): Promise<T | undefined> =>
	Promise.race([work.catch(() => undefined), new Promise<undefined>((resolve) => setTimeout(resolve, ms))]);

/**
 * All that signing out erases, whatever the button: the Day's copy and the last search. Never
 * an arrival: those given up have been, one by one, and the others wait for their account.
 */
async function leave() {
	forgetEventView();
	await within(closeCopy(), 1_000);
	submit();
}

/** `send` submits the form of the button tapped. */
export async function signOut(toast: ToastState, send: () => void): Promise<void> {
	if (busy) return;
	busy = true;
	submit = send;
	try {
		const own = await within(getOwnArrivals(), 1_000);
		if (own?.length || queueState.pending > 0) {
			const limit = new AbortController();
			const sent = await within(sendWaitingArrivals(limit.signal), LAST_SENDING_MS);
			limit.abort();
			lost = (await within(getOwnArrivals(), 1_000)) ?? own ?? [];
			if (lost.length > 0) {
				Object.assign(signingOut, { lost: lost.length, failure: null });
				return;
			}
			if (sent?.refused) {
				// Signed out, nobody would be told of it.
				queueState.verifying = true;
				toast.warning('Vous êtes toujours connecté·e', 'Une arrivée vient d’être refusée : à vérifier avant de partir.', 8000);
				return;
			}
		}
		if (await serverAnswers()) await leave();
		else sayNoNetwork(toast);
	} finally {
		busy = false;
	}
}

/** « Rester connecté·e »: the arrivals keep waiting. */
export function staySignedIn(): void {
	signingOut.lost = 0;
}

/** « Se déconnecter quand même ». Without the server the session would stay open, and the arrivals be lost for nothing. */
export async function signOutAnyway(): Promise<void> {
	if (signingOut.leaving) return;
	Object.assign(signingOut, { leaving: true, failure: null });
	try {
		if (!(await serverAnswers())) {
			signingOut.failure = 'Pas de réseau. Réessayez dans un instant.';
			return;
		}
		// « Rester connecté·e » may have been tapped while the server was asked.
		if (signingOut.lost === 0) return;
		await within(Promise.all(lost.map(forgetArrival)), 1_000);
		await leave();
	} finally {
		signingOut.leaving = false;
	}
}

/** Sending the server the arrivals recorded without a network. */
import { deserialize } from '$app/forms';
import { commitReplay, getArrivalQueue, queueState } from './arrival-queue.svelte.ts';
import { markOffline } from './online-state.svelte.ts';
import { replayQueue, type ArrivalEntry, type ArrivalSendResult } from './replay.ts';

export async function sendArrival(entry: ArrivalEntry): Promise<ArrivalSendResult> {
	try {
		// A form action called by hand: SvelteKit answers JSON only when
		// asked, in its own serialisation.
		const res = await fetch(
			`/staff/events/${entry.eventId}?/${entry.method === 'scan' ? 'scanCheckIn' : 'checkIn'}`,
			{
				method: 'POST',
				headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
				body: new URLSearchParams({
					reservationId: entry.reservationId,
					guests: String(entry.guests),
					clientId: entry.clientId
				})
			}
		);
		const action = deserialize(await res.text()) as {
			type: string;
			data?: { error?: string };
		};
		if (action.type === 'success') return 'ok';
		// The answer to any form once the session has ended (hooks.server.ts).
		if (action.type === 'redirect') return 'signed-out';
		if (action.type === 'failure') {
			return { conflict: action.data?.error ?? 'Une erreur est survenue.' };
		}
		return { conflict: 'Une erreur est survenue.' };
	} catch (error) {
		// No answer, or one that is not the app's: it goes again once the server answers.
		markOffline();
		throw error;
	}
}

/**
 * Sends every arrival waiting, of any event, before the page is loaded again. False when
 * some still wait for the server. With the session ended, loading the page asks to sign in.
 */
export async function sendWaitingArrivals(): Promise<boolean> {
	const entries = await getArrivalQueue();
	if (entries.length === 0) return true;
	queueState.sending = true;
	try {
		const { remaining, conflicts, signedOut } = await replayQueue(entries, sendArrival);
		const waiting = new Set(remaining.map((entry) => entry.clientId));
		await commitReplay(entries.filter((entry) => !waiting.has(entry.clientId)), conflicts);
		return signedOut || remaining.length === 0;
	} finally {
		queueState.sending = false;
	}
}

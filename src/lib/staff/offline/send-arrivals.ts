/** Sending the server the arrivals recorded without a network. */
import { deserialize } from '$app/forms';
import {
	findConflict,
	forgetArrival,
	getOwnArrivals,
	queueState,
	refreshQueueState,
	refuseArrival,
	waitAgain
} from './arrival-queue.svelte.ts';
import { markOffline, onlineState } from './online-state.svelte.ts';
import { readPage, refreshPage } from './pages.ts';
import { replayQueue, type ArrivalEntry, type ArrivalSendResult } from './replay.ts';
import { countInSnapshot } from './snapshot-store.ts';

/** Past this, an arrival goes again later: the server counts it once. */
const PATIENCE_MS = 15_000;

/** How often what could not leave is tried again. */
const EVERY_MS = 30_000;

export async function sendArrival(entry: ArrivalEntry, limit?: AbortSignal): Promise<ArrivalSendResult> {
	const patience = new AbortController();
	const giveUp = () => patience.abort();
	const timer = setTimeout(giveUp, PATIENCE_MS);
	limit?.addEventListener('abort', giveUp);
	try {
		limit?.throwIfAborted();
		const body = new URLSearchParams({
			reservationId: entry.reservationId,
			guests: String(entry.guests),
			clientId: entry.clientId,
			// The clock of a phone may be wrong, but it measures well: the server finds the
			// hour of the arrival from its own.
			waited: String(Math.max(0, Date.now() - Date.parse(entry.queuedAt)) || 0)
		});
		// Another tab may have changed account since this page opened.
		if (entry.account) body.set('account', entry.account.id);
		// A form action called by hand: SvelteKit answers JSON only when
		// asked, in its own serialisation.
		const res = await fetch(
			`/staff/events/${entry.eventId}?/${entry.method === 'scan' ? 'scanCheckIn' : 'checkIn'}`,
			{
				method: 'POST',
				headers: { accept: 'application/json', 'x-sveltekit-action': 'true' },
				body,
				signal: patience.signal
			}
		);
		const action = deserialize(await res.text()) as {
			type: string;
			status?: number;
			data?: { error?: string; otherAccount?: boolean; arrived?: number };
			error?: { message?: string };
		};
		switch (action.type) {
			case 'success':
				await countInSnapshot(entry.eventId, entry.reservationId, action.data?.arrived, new Date(entry.queuedAt));
				return 'ok';
			// The answer to any form once the session has ended (hooks.server.ts).
			case 'redirect':
				return 'signed-out';
			case 'failure':
				if (action.status === 401 || action.data?.otherAccount) return 'signed-out';
				return { conflict: action.data?.error ?? 'Une erreur est survenue.' };
			case 'error':
				// No longer of the team, or the Event is gone: trying again would change nothing.
				if (res.status === 403 || res.status === 404) {
					return { conflict: action.error?.message ?? 'Une erreur est survenue.' };
				}
				return 'failed';
		}
		throw new TypeError('Not an answer of the app');
	} catch (error) {
		// No answer, or one that is not the app's: it goes again once the server answers.
		markOffline();
		throw error;
	} finally {
		clearTimeout(timer);
		limit?.removeEventListener('abort', giveUp);
	}
}

/** Sends one, and says on the phone what the server has answered. */
async function deliver(entry: ArrivalEntry, limit?: AbortSignal): Promise<ArrivalSendResult> {
	const result = await sendArrival(entry, limit);
	if (result === 'ok' || result === 'duplicate') await forgetArrival(entry);
	else if (typeof result === 'object') await refuseArrival(entry, result.conflict);
	return result;
}

let last: Promise<unknown> = Promise.resolve();

/** One at a time for the whole phone, where the browser knows how; for this tab otherwise. */
async function alone<T>(run: () => Promise<T>): Promise<T> {
	if (navigator.locks) return await navigator.locks.request('germinal-arrivals', run);
	const turn = last.then(run);
	last = turn.catch(() => {});
	return turn;
}

/**
 * Sends every arrival waiting of the account signed in, of any event. Tells how many the
 * server has answered for, how many still wait, and whether the session has ended.
 */
export function sendWaitingArrivals(
	limit?: AbortSignal
): Promise<{ answered: number; refused: number; waiting: number; signedOut: boolean }> {
	return alone(async () => {
		const entries = await getOwnArrivals();
		queueState.failing = 0;
		if (entries.length === 0) return { answered: 0, refused: 0, waiting: 0, signedOut: false };
		queueState.sending = true;
		try {
			const { remaining, conflicts, signedOut } = await replayQueue(entries, (entry) => deliver(entry, limit));
			if (onlineState.online && !signedOut) queueState.failing = remaining.length;
			return {
				answered: entries.length - remaining.length,
				refused: conflicts.length,
				waiting: remaining.length,
				signedOut
			};
		} finally {
			queueState.sending = false;
			await refreshQueueState();
		}
	});
}

/**
 * While there is a network: sends what waits, now and then again. The page is read again once
 * they have left (before, they would count twice), or because the network was `missed`. With
 * the session ended, that reading opens the login page, and leads back here.
 */
export function keepSending(missed: boolean): () => void {
	let busy = false;
	async function send() {
		if (busy) return;
		busy = true;
		try {
			const { answered, waiting, signedOut } = await sendWaitingArrivals();
			if (answered > 0 || signedOut) await readPage();
			else if (missed && waiting === 0) await refreshPage();
			else return;
			missed = false;
		} finally {
			busy = false;
		}
	}
	void send();
	const timer = setInterval(send, EVERY_MS);
	return () => clearInterval(timer);
}

/**
 * « Renvoyer »: the same arrival, with the same id and the same hour. Refused again, it stays
 * where it is; without an answer, it waits with the others and leaves with them.
 */
export async function resendConflict(clientId: string): Promise<ArrivalSendResult | 'waits'> {
	const result = await alone(async () => {
		const conflict = findConflict(clientId);
		if (!conflict) return 'duplicate';
		const { error: _, ...entry } = conflict;
		try {
			const answer = await deliver(entry);
			if (answer === 'signed-out' || answer === 'failed') await waitAgain(conflict);
			return answer;
		} catch {
			await waitAgain(conflict);
			return 'waits';
		}
	});
	if (result === 'ok' || result === 'signed-out') await readPage();
	return result;
}

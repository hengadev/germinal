/**
 * Issue 061 — the pure half of the offline arrival replay: entries are
 * sent one by one, oldest first, with their client ids. Each answer
 * removes the entry (recorded, or a duplicate of the same attempt),
 * a refusal moves it to the conflicts list, and a network failure
 * stops the replay and keeps everything not yet confirmed. No
 * IndexedDB, no network — the caller decides what « send » means.
 */

/** Who recorded an arrival: enough to send it under the right name, and to say whose it is. */
export interface ArrivalAccount {
	id: string;
	firstName: string;
}

/** One arrival made offline, waiting for the network. */
export interface ArrivalEntry {
	/** Issue 059: the id that makes a replay count once. */
	clientId: string;
	eventId: string;
	reservationId: string;
	/** The party's name, for the conflicts sheet; null when not visible. */
	guestName: string | null;
	guests: number;
	method: 'scan' | 'manual';
	/** ISO timestamp of when the door let the party in, on the phone's clock. */
	queuedAt: string;
	/** The Event's Time Zone, to read `queuedAt` on. Missing from an arrival kept by an earlier
	 * version, or made before the phone knew it: it is read in Paris time. */
	timeZone?: string;
	/** Missing from an arrival kept by an earlier version. */
	account?: ArrivalAccount;
}

/** An entry the server refused: kept on the phone until it is seen. */
export interface ArrivalConflict extends ArrivalEntry {
	/** The server's French refusal message. */
	error: string;
}

/**
 * What a send came back with; a thrown error means the network failed. `failed`: the server
 * broke on this one, which waits and lets the others leave.
 */
export type ArrivalSendResult = 'ok' | 'duplicate' | 'signed-out' | 'failed' | { conflict: string };

/**
 * Replays `entries` (already sorted oldest first) through `send`.
 * Returns what is still waiting (the unsent, and the one whose send
 * threw or found the session ended), the conflicts the server answered
 * with, and whether the session has ended: nothing was refused then, and
 * the entries go once their account has signed in again.
 */
export async function replayQueue(
	entries: ArrivalEntry[],
	send: (entry: ArrivalEntry) => Promise<ArrivalSendResult>
): Promise<{ remaining: ArrivalEntry[]; conflicts: ArrivalConflict[]; signedOut: boolean }> {
	const failed: ArrivalEntry[] = [];
	const conflicts: ArrivalConflict[] = [];
	for (const [i, entry] of entries.entries()) {
		let result: ArrivalSendResult;
		try {
			result = await send(entry);
		} catch {
			// The network failed: stop here, keep this entry and the rest.
			return { remaining: [...failed, ...entries.slice(i)], conflicts, signedOut: false };
		}
		if (result === 'signed-out') {
			return { remaining: [...failed, ...entries.slice(i)], conflicts, signedOut: true };
		}
		if (result === 'failed') failed.push(entry);
		else if (typeof result === 'object') conflicts.push({ ...entry, error: result.conflict });
	}
	return { remaining: failed, conflicts, signedOut: false };
}

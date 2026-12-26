/**
 * Issue 060 — the Day's snapshot on the phone, in IndexedDB: the parties
 * of one Event's current Day with their ticket codes hashed. Refreshed by
 * the Staff Event page while online, read by the Scanner while offline,
 * and cleared at sign-out. Plain indexedDB API, no dependency.
 */
import { markOffline, markOnline, onlineState } from './online-state.svelte';
import { settleTimeLabel } from '#lib/components/staff/arrivees/helpers.ts';
import type { ScanParty } from '#lib/components/staff/scanner/types.ts';

export interface SnapshotParty extends ScanParty {
	/** SHA-256 hex of the ticket code — the code itself never leaves the server. */
	tokenHash: string;
}

export interface StoredSnapshot {
	eventId: string;
	day: string;
	takenAt: string;
	/** The Event's; missing from a copy taken before it was kept. */
	timeZone?: string;
	seatings: { id: string; startTime: string; parties: SnapshotParty[] }[];
}

const DB_NAME = 'germinal-staff';
const DB_VERSION = 2;
const STORE = 'day-snapshots';
export const QUEUE_STORE = 'arrival-queue';
export const CONFLICTS_STORE = 'arrival-conflicts';

export function openDb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = indexedDB.open(DB_NAME, DB_VERSION);
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains(STORE)) {
				request.result.createObjectStore(STORE, { keyPath: 'eventId' });
			}
			// Issue 061 : les arrivées en attente et leurs refus.
			for (const store of [QUEUE_STORE, CONFLICTS_STORE]) {
				if (!request.result.objectStoreNames.contains(store)) {
					request.result.createObjectStore(store, { keyPath: 'clientId' });
				}
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error);
	});
}

/**
 * Runs `run` in one transaction over several stores. Done only once the phone has written:
 * a full phone accepts a request, then drops the whole transaction.
 */
export async function withStores<T>(
	names: string[],
	mode: IDBTransactionMode,
	run: (store: (name: string) => IDBObjectStore) => IDBRequest<T>
): Promise<T> {
	const db = await openDb();
	try {
		return await new Promise<T>((resolve, reject) => {
			const transaction = db.transaction(names, mode);
			try {
				const request = run((name) => transaction.objectStore(name));
				transaction.oncomplete = () => resolve(request.result);
				transaction.onabort = () => reject(transaction.error ?? request.error);
			} catch (error) {
				// Nothing by halves: what came before the failure is not written either.
				transaction.abort();
				reject(error);
			}
		});
	} finally {
		db.close();
	}
}

export const withStore = <T>(
	name: string,
	mode: IDBTransactionMode,
	run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => withStores([name], mode, (store) => run(store(name)));

/** The arrivals that the server has counted since this page opened. */
let counted = 0;

/** Fetches the current Day's snapshot and stores it, alone in the store. */
export async function refreshSnapshot(eventId: string): Promise<StoredSnapshot | null> {
	try {
		for (let tries = 0; tries < 3; tries++) {
			const before = counted;
			const res = await fetch(`/staff/events/${eventId}/snapshot`, {
				headers: { accept: 'application/json' }
			});
			markOnline();
			if (!res.ok) return null;
			const snapshot = (await res.json()) as StoredSnapshot;
			// An arrival counted meanwhile may be missing from this copy: it is asked for again.
			if (counted !== before) continue;
			await withStore(STORE, 'readwrite', (store) => {
				store.clear();
				return store.put({ ...snapshot, eventId });
			});
			onlineState.copyTakenAt = snapshot.takenAt;
			return snapshot;
		}
	} catch (error) {
		if (error instanceof TypeError) markOffline();
	}
	return null;
}

/** The stored snapshot of an Event, or null. */
export async function getSnapshot(eventId: string): Promise<StoredSnapshot | null> {
	try {
		return await withStore(STORE, 'readonly', (store) => store.get(eventId));
	} catch {
		return null;
	}
}

/** Drops every stored snapshot (other Events, other Days, everything). */
export async function clearSnapshots(): Promise<void> {
	onlineState.copyTakenAt = null;
	try {
		await withStore(STORE, 'readwrite', (store) => store.clear());
	} catch {
		// The store may not exist yet — nothing to clear.
	}
}

/**
 * The server has counted an arrival, and says how many of the party are in: the copy says it
 * too, without waiting for its next reading. The arrivals that still wait on the phone are not
 * in the copy: whoever reads it adds them (see `withWaiting`).
 */
export async function countInSnapshot(
	eventId: string,
	reservationId: string,
	arrived: number | undefined,
	at = new Date()
): Promise<void> {
	counted++;
	if (arrived === undefined) return;
	try {
		await withStore(STORE, 'readwrite', (store) => {
			const reading: IDBRequest<StoredSnapshot | undefined> = store.get(eventId);
			reading.onsuccess = () => {
				const snapshot = reading.result;
				const party = snapshot?.seatings
					.flatMap((seating) => seating.parties)
					.find((party) => party.id === reservationId);
				if (!snapshot || !party) return;
				party.arrived = arrived;
				party.enteredAt = settleTimeLabel(at, snapshot.timeZone);
				store.put(snapshot);
			};
			return reading;
		});
	} catch {
		// Without a copy there is nothing to update.
	}
}

/** SHA-256 hex of a ticket code, with Web Crypto (over HTTPS, as the portal). */
export async function sha256Hex(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return Array.from(new Uint8Array(digest))
		.map((byte) => byte.toString(16).padStart(2, '0'))
		.join('');
}

/** Finds a party by hashed ticket code in an Event's stored snapshot. */
export async function findPartyByHash(
	eventId: string,
	tokenHash: string
): Promise<SnapshotParty | null> {
	const snapshot = await getSnapshot(eventId);
	if (!snapshot) return null;
	for (const seating of snapshot.seatings) {
		const party = seating.parties.find((party) => party.tokenHash === tokenHash);
		if (party) return party;
	}
	return null;
}

/**
 * Issue 060 — the Day's snapshot on the phone, in IndexedDB: the parties
 * of one Event's current Day with their ticket codes hashed. Refreshed by
 * the Staff Event page while online, read by the Scanner while offline.
 * Plain indexedDB API, no dependency.
 *
 * Before and after the Day, nobody of the Staff sees a Guest: the copy ends with it, and
 * belongs to the account that took it. The arrivals that wait are in the same database, in
 * stores of their own: nothing here erases them.
 */
import { markOffline, markOnline, onlineState } from './online-state.svelte';
import { hourOf, PARIS } from '#lib/utils/french-dates.ts';
import type { ScanParty } from '#lib/components/staff/scanner/types.ts';

export interface SnapshotParty extends ScanParty {
	/** SHA-256 hex of the ticket code — the code itself never leaves the server. */
	tokenHash: string;
}

export interface StoredSnapshot {
	eventId: string;
	/** Who took it: it holds what this person may see. */
	account: string;
	/** The cookie that says that this person is signed in (`signed-in-mark.ts`). This one and the
	 * four below are missing from a copy kept by an earlier version. */
	signedInMark?: string;
	firstName?: string;
	/** The Event's. */
	title?: string;
	/** How this person lets guests in: by their Ticket, by their name. */
	scans?: boolean;
	admitsByHand?: boolean;
	day: string;
	/** The instant at which the Day is over, told by the server. */
	endsAt: string;
	takenAt: string;
	/** The Event's. */
	timeZone: string;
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

/** The person signed in, and the Events whose guests they let in today, as last told by the server. */
let reader: { account: string; eventIds: string[] } | null = null;

/** The Time Zones of the Events this page knows: an hour at the door is read on their clock. */
const zones = new Map<string, string>();

export function knowZone(eventId: string, timeZone: string | undefined) {
	if (timeZone) zones.set(eventId, timeZone);
}

export const zoneOf = (eventId: string) => zones.get(eventId);

/** The copy that « Hors ligne » gives the age of. */
export function showCopy(copy: Pick<StoredSnapshot, 'takenAt' | 'timeZone'>) {
	onlineState.copyTakenAt = copy.takenAt;
	onlineState.copyTimeZone = copy.timeZone ?? null;
}

/** A copy kept by an earlier version does not say when it ends, and may hold the text of a diet. */
const isOver = (copy: StoredSnapshot) => !(Date.parse(copy.endsAt) > Date.now());

/** Erases the copies that `goes` points at, and gives those that stay. */
async function eraseCopies(goes: (copy: StoredSnapshot) => boolean): Promise<StoredSnapshot[]> {
	const stay: StoredSnapshot[] = [];
	try {
		await withStore(STORE, 'readwrite', (store) => {
			const reading: IDBRequest<StoredSnapshot[]> = store.getAll();
			reading.onsuccess = () => {
				for (const copy of reading.result) {
					if (goes(copy)) store.delete(copy.eventId);
					else stay.push(copy);
				}
			};
			return reading;
		});
	} catch {
		// What cannot be erased now is not read either.
		return [];
	}
	if (stay.length === 0) onlineState.copyTakenAt = null;
	return stay;
}

/** Erases the copy of a Day that is over, whoever is there: nobody has to be signed in. */
export const eraseCopyOver = () => eraseCopies(isOver);

/**
 * The server has just said who is signed in, and the Days whose guests they let in now: any
 * other copy is erased. The clock of the phone may be late, the server's is not.
 */
export function openCopyFor(account: string, days: { eventId: string; day: string }[]) {
	reader = { account, eventIds: days.map(({ eventId }) => eventId) };
	return eraseCopies(
		(copy) =>
			isOver(copy) ||
			copy.account !== account ||
			!days.some(({ eventId, day }) => eventId === copy.eventId && day === copy.day)
	);
}

/** Once a minute, and when the phone wakes up: the app can stay open past the end of the Day. */
export function eraseCopyInTime(): () => void {
	const timer = setInterval(eraseCopyOver, 60_000);
	document.addEventListener('visibilitychange', eraseCopyOver);
	return () => {
		clearInterval(timer);
		document.removeEventListener('visibilitychange', eraseCopyOver);
	};
}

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
			if (res.status === 403 || res.status === 404) {
				// No Day under way, or no longer of the team. A network that asks to sign in to it
				// refuses too, but not in the words of the app.
				const refusal = (await res.json()) as { message?: unknown } | null;
				if (typeof refusal?.message === 'string') await eraseCopies((copy) => copy.eventId === eventId);
			}
			if (!res.ok) return null;
			const snapshot = (await res.json()) as StoredSnapshot;
			// An arrival counted meanwhile may be missing from this copy: it is asked for again.
			if (counted !== before) continue;
			// Meanwhile too, the person may have signed out, or have been taken off the team.
			if (snapshot.account !== reader?.account || !reader.eventIds.includes(eventId)) return null;
			await withStore(STORE, 'readwrite', (store) => {
				store.clear();
				return store.put({ ...snapshot, eventId });
			});
			knowZone(eventId, snapshot.timeZone);
			showCopy(snapshot);
			return snapshot;
		}
	} catch (error) {
		if (error instanceof TypeError) markOffline();
	}
	return null;
}

const isSignedIn = ({ signedInMark }: StoredSnapshot) =>
	Boolean(signedInMark) && document.cookie.split('; ').includes(signedInMark!);

/** Whether a copy opened without the server may stay on screen. */
export const mayStay = (copy: StoredSnapshot) => !isOver(copy) && isSignedIn(copy);

/**
 * The copy for a page that no server has answered: nobody says who is signed in but the cookie
 * that signing out removes, from the Admin app too. Null when there is nothing to show.
 */
export async function openCopyWithoutServer(): Promise<StoredSnapshot | null> {
	const copies = await eraseCopies((copy) => isOver(copy) || (Boolean(copy.signedInMark) && !isSignedIn(copy)));
	const copy = copies.find(isSignedIn);
	if (!copy) return null;
	reader = { account: copy.account, eventIds: [copy.eventId] };
	knowZone(copy.eventId, copy.timeZone);
	showCopy(copy);
	return copy;
}

/** The stored snapshot of an Event, or null. One that may not be read any more is erased first. */
export async function getSnapshot(eventId: string): Promise<StoredSnapshot | null> {
	const copies = await eraseCopies((copy) => isOver(copy) || copy.account !== reader?.account);
	const copy = copies.find((copy) => copy.eventId === eventId) ?? null;
	knowZone(eventId, copy?.timeZone);
	return copy;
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

/** The person signs out: nothing is kept, not even a copy still on its way. */
export function closeCopy(): Promise<void> {
	reader = null;
	return clearSnapshots();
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
				party.enteredAt = hourOf(at, snapshot.timeZone ?? PARIS);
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

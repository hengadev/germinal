/**
 * The arrivals recorded without a network, on the phone: they wait in IndexedDB
 * ('arrival-queue'), and the server's refusals in 'arrival-conflicts'. Each belongs to the
 * account that recorded it: on a shared phone, it leaves under that name or not at all.
 *
 * An arrival leaves the phone only once the server has answered for it, or once somebody has
 * said so. What the phone cannot write (full, or its database closed) stays in memory.
 */
import { CONFLICTS_STORE, QUEUE_STORE, withStores, zoneOf } from './snapshot-store';
import { countWaiting } from './pending-arrivals.svelte.ts';
import type { ArrivalAccount, ArrivalConflict, ArrivalEntry } from './replay';
import { hourOf, PARIS } from '#lib/utils/french-dates.ts';
import type { ScanParty } from '#lib/components/staff/scanner/types.ts';
import type { ToastState } from '#lib/components/toast/state.svelte.ts';

/** What the line under the name of the app reads. */
export const queueState = $state({
	/** The arrivals that wait, of the account signed in. */
	pending: 0,
	/** Those of the other accounts. */
	others: { count: 0, names: [] as string[] },
	sending: false,
	/** Of those that wait, how many the server has just failed to record: none of them counts yet. */
	failing: 0,
	/** The refusals of the account signed in, and whether they are on screen. */
	conflicts: [] as ArrivalConflict[],
	verifying: false
});

type Kept = Map<string, ArrivalEntry>;
const STORES = [QUEUE_STORE, CONFLICTS_STORE];
const byId = (entries: ArrivalEntry[]): Kept => new Map(entries.map((entry) => [entry.clientId, entry]));

/** What the phone had, the last time it could be read. */
const written: Record<string, Kept> = { [QUEUE_STORE]: new Map(), [CONFLICTS_STORE]: new Map() };
/** What it has not written yet. */
const unwritten: Record<string, Kept> = { [QUEUE_STORE]: new Map(), [CONFLICTS_STORE]: new Map() };

function kept(store: string): ArrivalEntry[] {
	return [...new Map([...written[store], ...unwritten[store]]).values()].sort((a, b) =>
		a.queuedAt.localeCompare(b.queuedAt)
	);
}

let account: ArrivalAccount | null = null;
/** An arrival kept before accounts were belongs to nobody: whoever is signed in sends it. */
const isMine = (entry: ArrivalEntry) => !entry.account || entry.account.id === account?.id;

function show(): void {
	const waiting = kept(QUEUE_STORE);
	const others = waiting.filter((entry) => !isMine(entry));
	queueState.pending = waiting.length - others.length;
	queueState.others = {
		count: others.length,
		names: [...new Map(others.map(({ account }) => [account!.id, account!.firstName])).values()]
	};
	queueState.conflicts = kept(CONFLICTS_STORE).filter(isMine) as ArrivalConflict[];
	countWaiting(waiting);
}

/** Puts an arrival in one store and takes it out of the other, at once; with null, out of both. */
async function place(entry: ArrivalEntry, where: string | null): Promise<boolean> {
	const id = entry.clientId;
	for (const store of STORES) {
		written[store].delete(id);
		unwritten[store].delete(id);
	}
	if (where) unwritten[where].set(id, entry);
	show();
	try {
		await withStores(STORES, 'readwrite', (store) => {
			for (const name of STORES) if (name !== where) store(name).delete(id);
			if (where) store(where).put(entry);
			return store(QUEUE_STORE).count();
		});
	} catch {
		return false;
	}
	if (where && unwritten[where].get(id) === entry) {
		unwritten[where].delete(id);
		written[where].set(id, entry);
	}
	return true;
}

/** Reads the phone again: another tab may have sent, or added, some. */
export async function refreshQueueState(): Promise<void> {
	for (const store of STORES) for (const entry of [...unwritten[store].values()]) await place(entry, store);
	try {
		const read: Record<string, IDBRequest<ArrivalEntry[]>> = {};
		await withStores(STORES, 'readonly', (store) => {
			for (const name of STORES) read[name] = store(name).getAll();
			return read[CONFLICTS_STORE];
		});
		for (const store of STORES) written[store] = byId(read[store].result);
		// Refused, but the phone could not write it: it does not wait any more.
		for (const id of unwritten[CONFLICTS_STORE].keys()) written[QUEUE_STORE].delete(id);
	} catch {
		// It cannot be read now: what was known of it still holds.
	}
	show();
}

/** The person signed in, on every page of the Staff app. */
export function signedInAs({ id, firstName }: ArrivalAccount): Promise<void> {
	account = { id, firstName };
	return refreshQueueState();
}

/** Keeps an arrival made without a network, and counts it at once. */
export async function keepArrival(
	arrival: Omit<ArrivalEntry, 'queuedAt' | 'account'>,
	toast: ToastState
): Promise<void> {
	const entry: ArrivalEntry = { ...arrival, queuedAt: new Date().toISOString() };
	if (account) entry.account = account;
	const zone = zoneOf(entry.eventId);
	if (zone) entry.timeZone = zone;
	if (!(await place(entry, QUEUE_STORE))) {
		toast.warning('Le téléphone n’a pas pu garder cette arrivée', 'Ne fermez pas l’app avant son envoi.', 10_000);
	}
}

/** Whether the phone has written them all: one that is only in memory goes with the page. */
export const allWritten = () => STORES.every((store) => unwritten[store].size === 0);

/** The arrivals waiting, of every account, oldest first. */
export async function getArrivalQueue(): Promise<ArrivalEntry[]> {
	await refreshQueueState();
	return kept(QUEUE_STORE);
}

/** Those that the account signed in may send. */
export async function getOwnArrivals(): Promise<ArrivalEntry[]> {
	return (await getArrivalQueue()).filter(isMine);
}

/** A party of the phone's copy of the Day, with its arrivals that still wait. */
export async function withWaiting<Party extends ScanParty>(party: Party, timeZone?: string): Promise<Party> {
	const waiting = (await getArrivalQueue()).filter((entry) => entry.reservationId === party.id);
	const last = waiting.at(-1);
	if (!last) return party;
	return {
		...party,
		arrived: waiting.reduce((sum, { guests }) => sum + guests, party.arrived),
		enteredAt: hourOf(new Date(last.queuedAt), last.timeZone ?? timeZone ?? PARIS)
	};
}

/** The server has recorded it, or the person signing out gives it up. */
export const forgetArrival = (entry: ArrivalEntry) => place(entry, null);

/** The server has refused it: it is kept until somebody has seen why. */
export const refuseArrival = (entry: ArrivalEntry, error: string) => place({ ...entry, error } as ArrivalConflict, CONFLICTS_STORE);

/** A refusal that leaves again as an arrival like the others: same id, same hour. */
export function waitAgain(conflict: ArrivalConflict): Promise<boolean> {
	const { error: _, ...entry } = conflict;
	return place(entry, QUEUE_STORE);
}

/** The refusal itself, not what the screen makes of it: the phone could not write that. */
export const findConflict = (clientId: string) =>
	kept(CONFLICTS_STORE).find((entry) => entry.clientId === clientId) as ArrivalConflict | undefined;

/** « Vu » : the door has read the refusal, drop it from the phone. */
export async function dismissConflict(clientId: string): Promise<void> {
	const conflict = findConflict(clientId);
	if (conflict) await place(conflict, null);
}

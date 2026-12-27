/**
 * Stands in for the IndexedDB of a phone, which the browser of the tests does not have: what
 * the Staff app keeps there, on a phone that works, is full, or has closed its database.
 */
import { vi } from 'vitest';

type Row = Record<string, unknown>;
type Request = { result?: unknown; error?: unknown; transaction?: unknown; onsuccess?: () => void };

export const phone = {
	/** Nothing more can be written: the transaction is dropped at its end, as browsers do. */
	full: false,
	/** The database does not open. */
	closed: false,
	/** The phone has the database: opening it, unless given up, creates it. */
	created: false,
	stores: new Map<string, Map<string, Row>>()
};

const KEYS: Record<string, string> = { 'day-snapshots': 'eventId' };
const keyOf = (store: string, row: Row) => String(row[KEYS[store] ?? 'clientId']);

/** What a store holds, in no order that matters. */
export const stored = <T = Row>(store: string) => [...(phone.stores.get(store)?.values() ?? [])] as T[];

/** Puts rows in a store, as an earlier visit has left them. */
export function store(name: string, ...rows: object[]) {
	const kept = phone.stores.get(name) ?? new Map<string, Row>();
	for (const row of rows as Row[]) kept.set(keyOf(name, row), structuredClone(row));
	phone.stores.set(name, kept);
}

/** One transaction after the other. */
let last: Promise<void> = Promise.resolve();

function transaction(names: string[]) {
	const steps: (() => void)[] = [];
	const rows = new Map<string, Map<string, Row>>();
	let wrote = false;
	const tx = {
		error: null as unknown,
		oncomplete: () => {},
		onabort: () => {},
		abort: () => void (steps.length = 0),
		objectStore(name: string) {
			if (!names.includes(name)) throw new DOMException('', 'NotFoundError');
			const ask = (step: (kept: Map<string, Row>) => unknown, writes = false) => {
				const request: Request = {};
				wrote ||= writes;
				steps.push(() => {
					request.result = step(rows.get(name)!);
					request.onsuccess?.();
				});
				return request;
			};
			return {
				get: (key: string) => ask((kept) => structuredClone(kept.get(key))),
				getAll: () => ask((kept) => [...kept.values()].map((row) => structuredClone(row))),
				count: () => ask((kept) => kept.size),
				put(row: Row) {
					// What the screen made of it (a proxy) cannot be written: this throws, as a phone does.
					const copy = structuredClone(row);
					return ask((kept) => kept.set(keyOf(name, copy), copy) && keyOf(name, copy), true);
				},
				delete: (key: string) => ask((kept) => void kept.delete(key)),
				clear: () => ask((kept) => kept.clear())
			};
		}
	};
	last = last.then(async () => {
		for (const name of names) rows.set(name, new Map(phone.stores.get(name)));
		for (let step = steps.shift(); step; step = steps.shift()) {
			step();
			await null;
		}
		if (wrote && phone.full) {
			tx.error = new DOMException('', 'QuotaExceededError');
			tx.onabort();
			return;
		}
		for (const name of names) phone.stores.set(name, rows.get(name)!);
		tx.oncomplete();
	});
	return tx;
}

/** Gives the phone an empty storage. */
export function newPhone() {
	phone.full = phone.closed = phone.created = false;
	phone.stores = new Map();
	vi.stubGlobal('indexedDB', {
		open() {
			const request: Request & { onerror?: () => void; onupgradeneeded?: () => void } = {};
			queueMicrotask(() => {
				if (phone.closed) {
					request.error = new DOMException('', 'InvalidStateError');
					return request.onerror?.();
				}
				if (!phone.created && phone.stores.size === 0) {
					let givenUp = false;
					request.transaction = { abort: () => (givenUp = true) };
					request.result = { objectStoreNames: { contains: () => false }, createObjectStore() {} };
					request.onupgradeneeded?.();
					if (givenUp) return request.onerror?.();
				}
				phone.created = true;
				request.result = {
					transaction: (names: string | string[]) => transaction([names].flat()),
					close() {}
				};
				request.onsuccess?.();
			});
			return request;
		}
	});
}

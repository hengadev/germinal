/**
 * The Event editor's save controller (ADR 0010, issue 016).
 *
 * Owns each tab's save state and replaces the leave guard of issue 037.
 * A tab registers a `serialize()` (what it would save, as a comparable
 * string) and a `submit()` (save it, answer how it went). The controller
 * never touches the DOM or SvelteKit: clock and timers are injected, so it
 * runs under fake timers.
 *
 * Unsaved changes are found by comparing snapshots, as the leave guard
 * did: a tab's baseline is taken lazily, on the Admin's first interaction
 * (`touch`), so whatever a tab sets up on mount never counts as an edit.
 * A successful save forgets the baseline: the tab is clean until touched
 * and changed again. Editing a field then putting it back is not a change.
 *
 * Two modes:
 * - `draft`: with autosave on, a change saves the tab after `debounceMs`
 *   idle, a blur saves it at once. Never two saves in flight per tab: a
 *   save asked for during one runs once it is over. A tab registered with
 *   `autosave: false` only ever saves when asked. A tab registered `after`
 *   others (pricing after Seatings) waits for their saves before its own,
 *   and follows them: a change to one of them may change it too.
 * - `published`: changes only mark the tab; `saveAll()` saves every
 *   modified tab in registration order (Seatings before pricing) and
 *   `discardAll()` puts every tab back as saved.
 */

export type TabSaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'invalid' | 'failed';
export type EditorSaveMode = 'draft' | 'published';

/** How a tab's `submit()` went. `cancelled`: nothing was sent (a
 * confirmation was asked first, say); the tab keeps its changes.
 * `outdated`: nothing was saved, as the Event has changed since the tab was
 * filled, at `changedAt`; the tab keeps its changes. */
export type SaveOutcome =
	| { ok: true }
	| { ok: false; reason: 'invalid' | 'failed' | 'cancelled' | 'outdated'; message?: string; signIn?: boolean; fields?: string[]; changedAt?: string };

export interface EditorTab {
	/** What the tab would save, comparable as a string. */
	serialize(): string;
	/** Save the tab's whole content as one unit, as an edit of the Event as it
	 * was after the change `known`. */
	submit(known?: string | null): Promise<SaveOutcome>;
	/** Put the tab back as it was saved (published mode's « Annuler »). */
	restore?(): void;
	/** Whether `now` has nothing to save that `saved` did not have; by
	 * default, when they are equal. */
	same?(saved: string, now: string): boolean;
}

export interface EditorSaveTimers {
	setTimeout(callback: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

export interface EditorSaveOptions {
	mode?: EditorSaveMode;
	/** Draft mode saves by itself only when this is on. */
	autosave?: boolean;
	/** Idle time before a draft change is saved. */
	debounceMs?: number;
	now?: () => number;
	timers?: EditorSaveTimers;
	/** The last change of the Event that the page data shows. */
	shown?: string | null;
}

export interface EditorSaveSnapshot {
	mode: EditorSaveMode;
	/** The editor's one status, the most pressing of its tabs'. */
	status: TabSaveState;
	/** When a save last went through (ms since epoch), if any did. */
	lastSavedAt: number | null;
	/** Tabs holding unsaved changes. */
	dirtyCount: number;
	tabs: Record<string, TabSaveState>;
	/** The last refusal or failure, per tab. */
	messages: Record<string, string>;
}

export interface RegisterOptions {
	/** Whether this tab saves itself in draft mode (default: yes). */
	autosave?: boolean;
	/**
	 * Tabs saved before this one: its save first sends what they wait to
	 * save, waits for their saves in flight, then sends the tab as it is
	 * once they are through (pricing refers to Services saved by Seatings).
	 * It also follows them: what the Admin changes there is looked for here
	 * (a Day picked in Seatings has a price in pricing).
	 */
	after?: string[];
}

export interface TabSaveResult {
	id: string;
	outcome: SaveOutcome;
}

interface TabEntry {
	handle: EditorTab;
	/** Saves itself in draft mode, when the controller's autosave is on. */
	autosave: boolean;
	/** Tabs whose saves go first. */
	after: string[];
	state: TabSaveState;
	/** The change of the Event that the tab was filled from. A tab holding
	 * edits keeps its own when the page data moves on. */
	known: string | null;
	/** The tab as last saved, taken on first touch; null until then. */
	baseline: string | null;
	/** The serialization last seen, to tell a real change from a re-check. */
	lastSeen: string | null;
	timer: unknown;
	inFlight: Promise<SaveOutcome> | null;
	/** A save was asked for while one was in flight. */
	queued: boolean;
	/** The Admin changed the tab while it was being saved. */
	editedDuringSave: boolean;
	message?: string;
}

/** States that hold changes not yet stored. */
const UNSAVED: ReadonlySet<TabSaveState> = new Set(['dirty', 'saving', 'invalid', 'failed']);
/** The overall status is the first of these any tab is in. */
const STATUS_PRIORITY: TabSaveState[] = ['saving', 'failed', 'invalid', 'dirty', 'saved', 'clean'];

const DEFAULT_TIMERS: EditorSaveTimers = {
	setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
	clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class EditorSaveController {
	private tabs = new Map<string, TabEntry>();
	private listeners = new Set<(snapshot: EditorSaveSnapshot) => void>();
	private mode: EditorSaveMode;
	private autosave: boolean;
	private readonly debounceMs: number;
	private readonly now: () => number;
	private readonly timers: EditorSaveTimers;
	private lastSavedAt: number | null = null;
	private shown: string | null;

	constructor(options: EditorSaveOptions = {}) {
		this.mode = options.mode ?? 'draft';
		this.autosave = options.autosave ?? true;
		this.debounceMs = options.debounceMs ?? 2000;
		this.now = options.now ?? (() => Date.now());
		this.timers = options.timers ?? DEFAULT_TIMERS;
		this.shown = options.shown ?? null;
	}

	// ---- Registration and settings ------------------------------------------

	/** Add a tab; returns its unregistration. Order matters for `saveAll`. */
	register(id: string, handle: EditorTab, options: RegisterOptions = {}): () => void {
		this.tabs.set(id, { handle, autosave: options.autosave ?? true, after: options.after ?? [], state: 'clean', known: this.shown, baseline: null, lastSeen: null, timer: null, inFlight: null, queued: false, editedDuringSave: false });
		this.emit();
		return () => {
			const entry = this.tabs.get(id);
			if (entry?.handle !== handle) return;
			this.cancelTimer(entry);
			this.tabs.delete(id);
			this.emit();
		};
	}

	has(id: string): boolean {
		return this.tabs.has(id);
	}

	setMode(mode: EditorSaveMode): void {
		if (mode === this.mode) return;
		this.mode = mode;
		if (mode === 'published') {
			// Held edits never save themselves.
			for (const entry of this.tabs.values()) this.cancelTimer(entry);
		} else {
			// What was held saves itself, as any change of a draft.
			this.refresh();
			for (const [id, entry] of this.tabs) {
				if (!UNSAVED.has(entry.state) || !this.autosaves(entry)) continue;
				if (entry.state !== 'saving') this.schedule(id, entry);
				else if (entry.editedDuringSave) entry.queued = true;
			}
		}
		this.emit();
	}

	setAutosave(on: boolean): void {
		this.autosave = on;
		if (!on) for (const entry of this.tabs.values()) this.cancelTimer(entry);
	}

	subscribe(listener: (snapshot: EditorSaveSnapshot) => void): () => void {
		this.listeners.add(listener);
		listener(this.snapshot());
		return () => this.listeners.delete(listener);
	}

	// ---- What the Admin does --------------------------------------------------

	/** The Admin is about to interact with tab `id`: remember it, once, and
	 * the tabs that follow it. */
	touch(id: string): void {
		for (const each of this.withFollowers(id)) {
			const entry = this.tabs.get(each);
			if (!entry || entry.baseline !== null) continue;
			entry.baseline = entry.handle.serialize();
			entry.lastSeen = entry.baseline;
		}
	}

	/** The Admin may have changed tab `id`: compare it with its baseline, and
	 * the tabs that follow it with theirs. */
	changed(id: string): void {
		for (const each of this.withFollowers(id)) this.check(each, true);
	}

	/**
	 * Re-check every touched tab, for changes no input event reports (an
	 * upload finishing). A tab being saved is left alone: it may be
	 * refreshing itself from the saved data.
	 */
	refresh(): void {
		for (const id of this.tabs.keys()) this.check(id, false);
	}

	private check(id: string, byAdmin: boolean): void {
		const entry = this.tabs.get(id);
		if (!entry || entry.baseline === null) return;
		if (entry.state === 'saving') {
			if (!byAdmin) return;
			const current = entry.handle.serialize();
			if (current === entry.lastSeen) return;
			entry.lastSeen = current;
			entry.editedDuringSave = true;
			// A draft saves again once the save in flight is over.
			if (this.autosaves(entry)) entry.queued = true;
			return;
		}
		const current = entry.handle.serialize();
		if (current === entry.lastSeen) return;
		entry.lastSeen = current;

		if (this.isSaved(entry, current)) {
			this.cancelTimer(entry);
			entry.state = 'clean';
			entry.message = undefined;
		} else {
			// A refused or failed tab stays so until it is saved again.
			if (entry.state !== 'invalid' && entry.state !== 'failed') entry.state = 'dirty';
			if (this.autosaves(entry)) this.schedule(id, entry);
		}
		this.emit();
	}

	/** A field of tab `id` lost focus, and may have written its value as it was
	 * left (a Seating's time): a draft saves it at once. */
	blurred(id: string): void {
		const entry = this.tabs.get(id);
		if (!entry) return;
		this.changed(id);
		if (!this.autosaves(entry)) return;
		// A change waiting for its idle time goes now.
		for (const each of this.withFollowers(id)) {
			const waiting = this.tabs.get(each);
			if (waiting && waiting.timer !== null) void this.save(each);
		}
	}

	/**
	 * Save tab `id` now (its save button, a retry, an autosave). During a
	 * save already in flight, one more is queued; the answer is the last
	 * save's.
	 */
	save(id: string): Promise<SaveOutcome> {
		const entry = this.tabs.get(id);
		if (!entry) return Promise.resolve({ ok: false, reason: 'failed', message: 'Onglet inconnu' });
		this.cancelTimer(entry);
		if (entry.inFlight) {
			entry.queued = true;
			return entry.inFlight;
		}
		return this.run(id, entry);
	}

	/**
	 * Save now every change still waiting for its idle time (the Admin is
	 * leaving the page or the editor).
	 */
	flush(): void {
		for (const [id, entry] of this.tabs) if (entry.timer !== null) void this.save(id);
	}

	/** Resolves once no save is in flight, follow-ups included. */
	async idle(): Promise<void> {
		for (;;) {
			const flights = [...this.tabs.values()].map((entry) => entry.inFlight).filter((flight) => flight !== null);
			if (flights.length === 0) return;
			await Promise.allSettled(flights);
		}
	}

	/** Save again every tab whose save failed. */
	retry(): Promise<TabSaveResult[]> {
		return this.saveEach((entry) => entry.state === 'failed');
	}

	/** Save every tab holding changes, one after the other, in order. The first
	 * one that is outdated stops them all: it is for the Admin to decide. */
	saveAll(): Promise<TabSaveResult[]> {
		this.refresh();
		return this.saveEach((entry) => entry.state === 'dirty' || entry.state === 'invalid' || entry.state === 'failed');
	}

	/** Put every tab holding changes back as it was saved, with the tabs
	 * that follow it: they may keep something of a change without counting
	 * as modified (the price typed on a Day taken away since). */
	discardAll(): void {
		const held = [...this.tabs].filter(([, { state }]) => UNSAVED.has(state)).map(([id]) => id);
		for (const id of new Set(held.flatMap((each) => this.withFollowers(each)))) {
			const entry = this.tabs.get(id);
			if (!entry || entry.state === 'saving') continue;
			this.cancelTimer(entry);
			this.putBack(entry);
			if (!UNSAVED.has(entry.state)) continue;
			entry.state = 'clean';
			entry.message = undefined;
		}
		this.emit();
	}

	/** The page data shows the Event as it is after the change `shown`. */
	show(shown: string | null): void {
		this.shown = shown;
	}

	/** Whether a tab holding no change was filled from an older Event than the
	 * page data shows. */
	hasOlder(): boolean {
		this.refresh();
		return [...this.tabs.values()].some((entry) => !UNSAVED.has(entry.state) && entry.known !== this.shown);
	}

	/** Bring every tab holding no change up to what is saved now: another
	 * screen has saved the same Event. The tabs already filled from what the
	 * page data shows are left alone. */
	followSaved(): void {
		this.refresh();
		for (const entry of this.tabs.values()) {
			if (UNSAVED.has(entry.state) || entry.known === this.shown) continue;
			this.putBack(entry);
		}
	}

	/** This page has itself brought the Event from the change `from` to `to`, by
	 * saving tab `savedId` if any: who knew the first knows the second. A tab
	 * that knew an older one still does not know what came between. */
	ownChange(from: string, to: string, savedId?: string): void {
		for (const [id, entry] of this.tabs) if (id === savedId || entry.known === from) entry.known = to;
	}

	/** The Admin was told of the change `changedAt` and replaces it: every tab
	 * holding changes may go over it, and over nothing later. */
	replace(changedAt: string): void {
		for (const entry of this.tabs.values()) if (UNSAVED.has(entry.state)) entry.known = changedAt;
	}

	// ---- What the editor reads -------------------------------------------------

	state(id: string): TabSaveState | undefined {
		return this.tabs.get(id)?.state;
	}

	/** Whether leaving now would lose something (the leave guard). */
	isDirty(): boolean {
		this.refresh();
		for (const entry of this.tabs.values()) if (UNSAVED.has(entry.state)) return true;
		return false;
	}

	snapshot(): EditorSaveSnapshot {
		const tabs: Record<string, TabSaveState> = {};
		const messages: Record<string, string> = {};
		let dirtyCount = 0;
		for (const [id, entry] of this.tabs) {
			tabs[id] = entry.state;
			if (entry.message) messages[id] = entry.message;
			if (UNSAVED.has(entry.state)) dirtyCount++;
		}
		const states = new Set(Object.values(tabs));
		const status = STATUS_PRIORITY.find((state) => states.has(state)) ?? 'clean';
		return { mode: this.mode, status, lastSavedAt: this.lastSavedAt, dirtyCount, tabs, messages };
	}

	// ---- Internals -------------------------------------------------------------

	/** Tab `id`, then the tabs that follow it (registered `after` it). */
	private withFollowers(id: string): string[] {
		return [id, ...[...this.tabs].filter(([, entry]) => entry.after.includes(id)).map(([follower]) => follower)];
	}

	/** Whether the tab, holding `current`, has nothing to save. */
	private isSaved({ handle, baseline }: TabEntry, current: string): boolean {
		return baseline !== null && (current === baseline || (handle.same?.(baseline, current) ?? false));
	}

	private putBack(entry: TabEntry): void {
		entry.handle.restore?.();
		entry.known = this.shown;
		entry.baseline = null;
		entry.lastSeen = null;
	}

	private autosaves(entry: TabEntry): boolean {
		return this.mode === 'draft' && this.autosave && entry.autosave;
	}

	private schedule(id: string, entry: TabEntry): void {
		this.cancelTimer(entry);
		entry.timer = this.timers.setTimeout(() => {
			entry.timer = null;
			void this.save(id);
		}, this.debounceMs);
	}

	private cancelTimer(entry: TabEntry): void {
		if (entry.timer === null) return;
		this.timers.clearTimeout(entry.timer);
		entry.timer = null;
	}

	private async saveEach(pick: (entry: TabEntry) => boolean): Promise<TabSaveResult[]> {
		const ids = [...this.tabs].filter(([, entry]) => pick(entry)).map(([id]) => id);
		const results: TabSaveResult[] = [];
		for (const id of ids) {
			const outcome = await this.save(id);
			results.push({ id, outcome });
			if (!outcome.ok && outcome.reason === 'outdated') break;
		}
		return results;
	}

	private run(id: string, entry: TabEntry): Promise<SaveOutcome> {
		entry.queued = false;
		entry.editedDuringSave = false;
		entry.state = 'saving';
		entry.message = undefined;
		// What is being saved: the next baseline if nothing changes meanwhile.
		let sent = entry.handle.serialize();
		entry.lastSeen = sent;
		this.emit();

		const flight = (async (): Promise<SaveOutcome> => {
			let outcome: SaveOutcome;
			try {
				const first = this.firstOf(entry.after);
				if (first) {
					await first;
					// The tab may have followed their saves (or the Admin
					// typed meanwhile): what goes is what it holds now.
					sent = entry.handle.serialize();
					entry.lastSeen = sent;
					entry.editedDuringSave = false;
					entry.queued = false;
				}
				outcome = await entry.handle.submit(entry.known);
			} catch (error) {
				outcome = { ok: false, reason: 'failed', message: error instanceof Error ? error.message : undefined };
			}
			if (this.tabs.get(id) !== entry) return outcome;
			entry.inFlight = null;

			if (outcome.ok) {
				this.lastSavedAt = this.now();
				if (entry.editedDuringSave) {
					// Changed during the save: what was sent is the new baseline.
					entry.baseline = sent;
					entry.lastSeen = null;
					entry.state = 'dirty';
				} else {
					// Clean until touched again: the tab may refresh itself
					// from the saved data (generated English) without that
					// counting as an edit.
					entry.baseline = null;
					entry.lastSeen = null;
					entry.state = 'saved';
				}
			} else if (outcome.reason === 'cancelled' || outcome.reason === 'outdated') {
				entry.state = this.isSaved(entry, entry.handle.serialize()) ? 'clean' : 'dirty';
			} else {
				entry.state = outcome.reason;
				entry.message = outcome.message;
			}

			if (entry.queued && (outcome.ok || outcome.reason === 'cancelled')) {
				this.emit();
				return this.run(id, entry);
			}
			entry.queued = false;
			this.emit();
			if (outcome.ok) this.resumeFollowers(id);
			return outcome;
		})();
		entry.inFlight = flight;
		return flight;
	}

	/**
	 * Tab `id` is saved: a tab that follows it and could not go without it
	 * (the price of a meal whose Day had been refused) goes now.
	 */
	private resumeFollowers(id: string): void {
		for (const follower of this.withFollowers(id).slice(1)) {
			const entry = this.tabs.get(follower);
			if (entry && entry.state === 'dirty' && entry.timer === null && this.autosaves(entry)) void this.save(follower);
		}
	}

	/**
	 * Save now what tabs `ids` wait to save; then, if any of them has a
	 * save in flight, a promise resolving once none has (null at once
	 * otherwise, so a tab with nothing to wait for posts synchronously).
	 */
	private firstOf(ids: string[]): Promise<void> | null {
		for (const id of ids) {
			const entry = this.tabs.get(id);
			if (entry && entry.timer !== null) void this.save(id);
		}
		const flights = () => ids.map((id) => this.tabs.get(id)?.inFlight ?? null).filter((flight) => flight !== null);
		if (flights().length === 0) return null;
		return (async () => {
			for (let pending = flights(); pending.length > 0; pending = flights()) await Promise.allSettled(pending);
		})();
	}

	private emit(): void {
		if (this.listeners.size === 0) return;
		const snapshot = this.snapshot();
		for (const listener of this.listeners) listener(snapshot);
	}
}

/** « il y a 2 min »: how long ago `savedAt` was, for the save status. */
export function formatSavedAgo(savedAt: number, now: number): string {
	const seconds = Math.max(0, Math.round((now - savedAt) / 1000));
	if (seconds < 45) return 'à l’instant';
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `il y a ${minutes} min`;
	const hours = Math.round(minutes / 60);
	if (hours < 24) return `il y a ${hours} h`;
	const days = Math.round(hours / 24);
	return `il y a ${days} j`;
}

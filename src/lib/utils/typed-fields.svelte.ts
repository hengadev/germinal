/**
 * The fields of a form saved with a button: what is typed, against what is saved. Text put
 * back as it was is saved text. The answers of the server never write over newer typing,
 * and a form without an answer keeps the page.
 */
import { untrack } from 'svelte';
import { sending, type Options } from './sending.svelte.ts';

/** The server trims what it stores, and a textarea has its own ends of line. */
const same = (a: string, b: string) => a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim();

export function typedFields<T extends Record<string, string>>(
	/** Whose fields they are: another one starts again from what is saved. */
	key: () => string,
	saved: () => T,
	/** What the server gave back with a refusal, and why, and whether it has just saved. */
	answered: { typed?: Partial<T>; error?: string; saved?: boolean } = {}
) {
	let shown = untrack(key);
	const values = $state<T>({ ...untrack(saved), ...answered.typed });
	let base = $state.raw<T>(untrack(saved));
	let taken = $state(answered.saved ?? false);
	const names = Object.keys(values) as (keyof T)[];

	$effect.pre(() => {
		const next = saved();
		const whose = key();
		untrack(() => {
			const other = whose !== shown;
			for (const name of names) {
				if (other || same(values[name], base[name])) values[name] = next[name];
			}
			if (other) {
				taken = false;
				save.clear();
			}
			base = next;
			shown = whose;
		});
	});

	const dirty = () => names.some((name) => !same(values[name], base[name]));

	/** The server has taken `sent`: what it stored takes its place, unless typed over since. */
	function accept(sent: T, stored: T) {
		for (const name of names) {
			if (values[name] === sent[name]) values[name] = stored[name];
		}
		base = stored;
	}

	/** A button that sends the fields: « Enregistrer », or one that saves them on its way elsewhere. */
	function sends(options: Partial<Options> = {}) {
		let sent = values as T;
		return sending({
			says: 'text',
			reset: false,
			inPage: true,
			...options,
			before: () => {
				sent = { ...$state.snapshot(values) } as T;
				taken = false;
			},
			after: async (answer) => {
				accept(sent, saved());
				taken = true;
				await options.after?.(answer);
			},
			// The answer leads to another page, with what was sent saved: nothing left to ask
			// about. Not so when the session has ended, and the login page opens.
			leaving: (location) => {
				if (!location.startsWith('/login')) accept(sent, sent);
			}
		});
	}
	const save = sends({ refused: answered.error });

	return {
		values,
		/** « Enregistrer ». */
		save,
		sends,
		/** « Annuler »: what is saved takes the place of what was typed. */
		putBack: () => {
			for (const name of names) values[name] = base[name];
		},
		/** Leaving now loses nothing that is wanted: the page itself is being erased. */
		letGo: () => accept(values, { ...values }),
		get dirty() {
			return dirty();
		},
		/** « Enregistré », until the next key. */
		get justSaved() {
			return taken && !dirty();
		},
		typing() {
			taken = false;
		},
	};
}

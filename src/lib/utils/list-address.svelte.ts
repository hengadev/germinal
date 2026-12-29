/**
 * What is chosen on a list of the admin, the search, the filters, the order and the tab,
 * lives in the page's address: a reload, a bookmark and a Back bring the list as it was.
 * A page reads it from there and keeps no copy; only what is being typed is held here,
 * until the address says it.
 *
 * A change replaces the address, so typing adds nothing to Back. What the page filters by
 * itself (`inPage`) asks the server nothing; the rest reads the page's data again, without
 * taking the cursor away.
 */
import { onDestroy, untrack } from 'svelte';
import { afterNavigate, goto } from '$app/navigation';
import { navigating, page } from '$app/state';
import { browser } from '$app/env';

/**
 * The address on screen. `page.url` does not follow an address changed without loading a
 * page, and after a Back to one it says what it was before.
 */
export function address(): URL {
	return new URL(browser ? location.href : page.url.href);
}

/** What the address says of a menu; `''`, the whole list, when it is none of its choices. */
export function oneOf<const T extends string>(value: string | null, choices: readonly T[]): T | '' {
	return choices.find((choice) => choice === value) ?? '';
}

/** What an action left in the address, to be said once: any choice forgets it. */
const ONCE = ['erased', 'issued'];

export function listAddress<T extends string = never>({
	typed: fields = [],
	inPage = [],
	pause = 300
}: {
	/** The names that are typed, not picked: written after a short pause. */
	typed?: readonly T[];
	/** The names that the page filters by itself. */
	inPage?: readonly string[];
	/** How long the typing has to stop before the server is asked. */
	pause?: number;
} = {}) {
	let params = $state.raw(address().searchParams);
	const inAddress = () => Object.fromEntries(fields.map((name) => [name, params.get(name) ?? ''])) as Record<T, string>;
	const typed = $state(inAddress());
	// What the address was last known to say of what is typed.
	let written: Record<string, string> = inAddress();
	let timer: ReturnType<typeof setTimeout> | undefined;

	function write(changes: Record<string, string> = {}) {
		clearTimeout(timer);
		const here = address();
		const going = navigating.to?.url;
		// Another page is being opened: nothing is written over it.
		if (going && going.pathname !== here.pathname) return;
		// An answer may still be awaited: what it was asked stays asked.
		const url = new URL(going ?? here);
		const values: [string, string][] = [
			...fields.map((name): [string, string] => [name, typed[name].trim()]),
			...Object.entries(changes)
		];
		for (const name of fields) written[name] = typed[name];
		const changed = values.filter(([name, value]) => (url.searchParams.get(name) ?? '') !== value);
		if (changed.length === 0) return;
		for (const [name, value] of changed) {
			if (value) url.searchParams.set(name, value);
			else url.searchParams.delete(name);
		}
		// Another choice starts at the first page.
		for (const name of ['page', ...ONCE]) url.searchParams.delete(name);
		params = url.searchParams;
		const shallow = changed.every(([name]) => inPage.includes(name));
		goto(url, shallow ? { shallow: true, replace: true, state: page.state } : { replace: true, reset: false });
	}

	$effect(() => {
		const now = fields.map((name) => [name, typed[name]] as const);
		if (now.every(([name, value]) => value === written[name])) return;
		untrack(() => {
			clearTimeout(timer);
			const wait = fields.every((name) => inPage.includes(name)) ? 0 : pause;
			timer = setTimeout(write, wait);
		});
	});

	// A Back, a link or a form has changed the address: the fields say what it says. Not
	// after a `goto`, which is how this writes: its answer may come once more is typed.
	afterNavigate(({ type }) => {
		if (type === 'enter') return;
		params = address().searchParams;
		if (type === 'goto') return;
		clearTimeout(timer);
		for (const name of fields) typed[name] = written[name] = params.get(name) ?? '';
	});

	onDestroy(() => clearTimeout(timer));

	return {
		/** What is typed in each field, to be bound to it. */
		typed,
		/** What the address says, for what the page filters by itself. */
		get(name: string): string | null {
			return params.get(name);
		},
		/** A menu was changed: written at once, with what is typed. `''` removes it. */
		choose(changes: Record<string, string>) {
			write(changes);
		},
		/** Empties the fields and the menus named. */
		clear(...menus: string[]) {
			for (const name of fields) typed[name] = '';
			write(Object.fromEntries(menus.map((name) => [name, ''])));
		}
	};
}

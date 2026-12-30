<script lang="ts">
	/**
	 * A button that sends one thing about a row, without a field to fill: what it did, or why it
	 * did not, is said by a toast.
	 */
	import type { Snippet } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { sending, type Says } from '#lib/utils/sending.svelte.ts';
	import SendButton from './SendButton.svelte';

	let {
		action,
		fields = {},
		says = 'button',
		doing,
		told,
		saved = '',
		refusal,
		ondone,
		onrefused,
		onlyRead = false,
		...button
	}: {
		action: string;
		/** What it is about. */
		fields?: Record<string, string | string[]>;
		says?: Says;
		doing: string;
		/** The title of the toast, if it needs one, and its text when the server gives none. */
		told?: string;
		saved?: string;
		refusal?: string;
		ondone?: () => void;
		/** The server refused: the row may no longer say what is true. */
		onrefused?: () => void;
		/** The page has words of its own for its `form`: it is read again without it. */
		onlyRead?: boolean;
		iconOnly?: boolean;
		disabled?: boolean;
		title?: string;
		'aria-label'?: string;
		class?: string;
		children: Snippet;
	} = $props();

	const toast = getToastContext();
	// svelte-ignore state_referenced_locally (a button does one thing, for as long as it is there)
	const send = sending({
		says,
		toast,
		refusal,
		done: ({ message, success }) => {
			// Some actions answer with a sentence, others only that it is done.
			const text = message ?? (typeof success === 'string' ? success : saved);
			if (told) toast.success(told, text);
			else toast.success(text);
			ondone?.();
			return !onlyRead;
		},
		failed: (_problem, answer) => {
			if (answer) onrefused?.();
		},
		after: () => (onlyRead ? refreshAll() : undefined)
	});
</script>

<form method="POST" {action} use:enhance={send.enhance}>
	{#each Object.entries(fields) as [name, value] (name)}
		{#each [value].flat() as one (one)}
			<input type="hidden" {name} value={one} />
		{/each}
	{/each}
	<SendButton {...button} {doing} busy={send.busy} />
</form>

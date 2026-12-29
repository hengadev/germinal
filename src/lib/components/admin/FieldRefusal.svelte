<script lang="ts">
	/**
	 * Under a field: why the server, or the form before it sends, will not have it (`sending`).
	 * The place is there from the start. A refusal is tied to the field and takes the cursor
	 * there; typing takes it away.
	 */
	import { tick, type Snippet } from 'svelte';
	import type { Problem } from '#lib/utils/sending.svelte.ts';

	let {
		send,
		name,
		of,
		class: look = 'min-h-9 pt-1 text-xs leading-4',
		children
	}: {
		send: { refusalAt: (field: string) => Problem | null; clear: () => void };
		/** The field as the refusal names it. */
		name: string;
		/** The `id` of its control. */
		of: string;
		/** The size of the place. */
		class?: string;
		/** What the line says when nothing is wrong. The control is tied to it: `aria-describedby="{of}-refusal"`. */
		children?: Snippet;
	} = $props();

	const refusal = $derived(send.refusalAt(name));

	$effect(() => {
		const field = refusal && document.getElementById(of);
		if (!field) return;
		const describedBy = field.getAttribute('aria-describedby');
		field.setAttribute('aria-invalid', 'true');
		// A field with a hint on this line is tied to it already.
		if (!describedBy?.split(' ').includes(`${of}-refusal`)) {
			field.setAttribute('aria-describedby', [describedBy, `${of}-refusal`].filter(Boolean).join(' '));
		}
		field.addEventListener('input', send.clear);
		// After the form is free again: its fields may have been blocked while it was on its way.
		tick().then(() => field.focus());
		return () => {
			field.removeAttribute('aria-invalid');
			if (describedBy) field.setAttribute('aria-describedby', describedBy);
			else field.removeAttribute('aria-describedby');
			field.removeEventListener('input', send.clear);
		};
	});
</script>

<span id="{of}-refusal" aria-live="polite" class="block {look}">
	{#if refusal}
		<span class="text-red-700 dark:text-red-300">{refusal.text}</span>
	{:else}
		{@render children?.()}
	{/if}
</span>

<script lang="ts">
	/**
	 * The button that sends a form of the admin (`sending`): blocked while it works, with what it
	 * does. It never gets narrower than its own name, so what is beside it stays in place.
	 */
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';
	import { Loader2 } from '@lucide/svelte';

	let {
		busy,
		doing,
		iconOnly = false,
		disabled = false,
		type = 'submit',
		class: look = '',
		children,
		...rest
	}: Omit<HTMLButtonAttributes, 'class' | 'children'> & {
		busy: boolean;
		/** « Enregistrement… », « Envoi… » */
		doing: string;
		/** The name of the button is an icon: what it does is only for a screen reader. */
		iconOnly?: boolean;
		class?: string;
		children: Snippet;
	} = $props();
</script>

<button {...rest} {type} disabled={busy || disabled} aria-busy={busy} class="{look} disabled:cursor-not-allowed disabled:opacity-50">
	<span class="inline-grid items-center justify-items-center *:[grid-area:1/1]">
		<span class="inline-flex items-center justify-center gap-2 {busy ? 'invisible' : ''}" aria-hidden={busy || undefined}>
			{@render children()}
		</span>
		{#if busy}
			<span class="inline-flex items-center justify-center gap-2 whitespace-nowrap">
				<Loader2 size={16} class="shrink-0 animate-spin" aria-hidden="true" />
				<span class={iconOnly ? 'sr-only' : ''}>{doing}</span>
			</span>
		{/if}
	</span>
</button>

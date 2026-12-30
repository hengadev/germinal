<script lang="ts">
	// One answer of a window that asks a question: its name, and what it means.
	import { Check } from '@lucide/svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let {
		name,
		explanation,
		current = false,
		...button
	}: Omit<HTMLButtonAttributes, 'name'> & {
		name: string;
		explanation: string;
		/** The answer of today, marked. */
		current?: boolean;
	} = $props();

	const uid = $props.id();
</script>

<!-- Every answer goes under one name, whichever is clicked. -->
<button
	{...button}
	name="payment"
	aria-labelledby="{uid}-name"
	aria-describedby="{uid}-explanation"
	aria-current={current ? 'true' : undefined}
	class="flex w-full items-center gap-3 rounded-lg border bg-background px-4 py-3 text-left text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none cursor-pointer {current
		? 'border-foreground ring-1 ring-foreground'
		: 'border-border-input'}"
>
	<span class="min-w-0 flex-1">
		<span id="{uid}-name" class="block text-sm font-semibold">{name}</span>
		<span id="{uid}-explanation" class="block text-sm text-foreground-alt">{explanation}</span>
	</span>
	{#if current}<Check size={18} class="shrink-0" aria-hidden="true" />{/if}
</button>

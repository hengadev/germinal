<!--
	A row of a table as a card, for the screens too narrow for the table: its name, what is under
	it, names and values, and its actions. A screen reader hears a list of names and values.

	With `href`, the name is a link and the whole card answers to a tap; what is in `actions` and
	in the folded part stays above it. An empty value is written « — »: a card never drops a line.
-->
<script lang="ts" module>
	import type { Snippet } from 'svelte';

	export interface CardValue {
		name: string;
		/** A text, or a snippet for a badge. */
		value: string | number | Snippet | null | undefined;
		/** The main figure. */
		large?: boolean;
		/** On the whole width of the card. */
		wide?: boolean;
	}
</script>

<script lang="ts">
	interface Props {
		title: string;
		href?: string;
		/** Under the name: badges, an email. */
		under?: Snippet;
		values?: CardValue[];
		/** Out of sight until « Plus de détails ». */
		folded?: CardValue[];
		actions?: Snippet;
	}

	let { title, href, under, values = [], folded = [], actions }: Props = $props();

	const id = $props.id();
</script>

{#snippet list(items: CardValue[])}
	<dl class="grid grid-cols-2 gap-3">
		{#each items as item (item.name)}
			<div class="min-w-0 {item.wide ? 'col-span-2' : ''}">
				<dt class="text-xs text-foreground-alt">{item.name}</dt>
				<dd class="break-words text-foreground {item.large ? 'text-lg font-semibold' : 'text-sm font-medium'}">
					{#if typeof item.value === 'function'}
						{@render item.value()}
					{:else}
						{item.value === null || item.value === undefined || item.value === '' ? '—' : item.value}
					{/if}
				</dd>
			</div>
		{/each}
	</dl>
{/snippet}

<article aria-labelledby="{id}-title" class="relative rounded-lg border border-border-card bg-background p-4">
	<h2 id="{id}-title" class="break-words font-semibold text-foreground">
		{#if href}
			<a {href} class="after:absolute after:inset-0 after:rounded-lg">{title}</a>
		{:else}
			{title}
		{/if}
	</h2>
	{#if under}
		<div class="mt-1 min-w-0">{@render under()}</div>
	{/if}
	{#if values.length}
		<div class="mt-3">{@render list(values)}</div>
	{/if}
	{#if folded.length}
		<details class="relative z-10 mt-2">
			<summary class="flex min-h-11 cursor-pointer items-center text-sm font-medium text-foreground-alt">Plus de détails</summary>
			{@render list(folded)}
		</details>
	{/if}
	{#if actions}
		<div class="relative z-10 mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border-card pt-3">
			{@render actions()}
		</div>
	{/if}
</article>

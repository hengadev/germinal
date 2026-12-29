<!--
	A row of a table as a card, for the screens too narrow for the table: its name, what is under
	it, names and values, and its actions. A screen reader hears a list of names and values.

	With `href`, the name is a link and the whole card answers to a tap. What can be tapped in
	`under`, in a value, in `actions` or in the folded part stays above it: it is positioned and
	comes later in the page. No z-index, which would make a layer of its own and keep a window
	opened from the card under the header and the bar of a phone.

	`level` is that of the name: one under the title above the cards, if there is one. An empty value is written « — »: a card never drops a line.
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
		level?: 2 | 3 | 4;
		/** Under the name: badges, an email. */
		under?: Snippet;
		values?: CardValue[];
		/** Out of sight until « Plus de détails ». */
		folded?: CardValue[];
		actions?: Snippet;
	}

	let { title, href, level = 2, under, values = [], folded = [], actions }: Props = $props();

	const id = $props.id();
	const above = '[&_a]:relative [&_button]:relative [&_summary]:relative';
</script>

{#snippet list(items: CardValue[])}
	<dl class="grid grid-cols-2 gap-3">
		{#each items as item (item.name)}
			<div class="min-w-0 {item.wide ? 'col-span-2' : ''}">
				<dt class="text-xs text-foreground-alt">{item.name}</dt>
				<dd class="{above} break-words text-foreground {item.large ? 'text-lg font-semibold' : 'text-sm font-medium'}">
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

<article aria-labelledby="{id}-title" class="relative scroll-my-4 rounded-lg border border-border-card bg-background p-4">
	<svelte:element this={`h${level}`} id="{id}-title" class="break-words font-semibold text-foreground">
		{#if href}
			<a {href} class="after:absolute after:inset-0 after:rounded-lg">{title}</a>
		{:else}
			{title}
		{/if}
	</svelte:element>
	{#if under}
		<div class="mt-1 min-w-0 {above}">{@render under()}</div>
	{/if}
	{#if values.length}
		<div class="mt-3">{@render list(values)}</div>
	{/if}
	{#if folded.length}
		<details class="relative mt-2">
			<summary class="flex min-h-11 cursor-pointer items-center text-sm font-medium text-foreground-alt">Plus de détails</summary>
			{@render list(folded)}
		</details>
	{/if}
	{#if actions}
		<div class="relative mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-border-card pt-3">
			{@render actions()}
		</div>
	{/if}
</article>

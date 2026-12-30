<script lang="ts">
	// The search and the filters above a list. On a computer they stand in a row. Below `lg`
	// the list opens on its content: one line with the search and « Filtres », whose drawer
	// holds the other fields. They apply as they are changed, as on a computer.
	import { untrack, type Snippet } from 'svelte';
	import { SlidersHorizontal, X } from '@lucide/svelte';
	import { navigating } from '$app/state';
	import Drawer from '#lib/components/ui/Drawer.svelte';
	import ResetFilters from '#lib/components/admin/ResetFilters.svelte';
	import { address } from '#lib/utils/list-address.svelte.ts';

	let {
		search,
		fields,
		summary,
		active,
		results,
		filtered,
		onreset,
		card = true
	}: {
		/** The search field, drawn once. It takes the ids it is given. */
		search?: Snippet<[string]>;
		/** The other fields: in the row, and in the drawer while it is open, each with its own ids. */
		fields: Snippet<[string]>;
		/** How many the list shows, kept in sight under the line. */
		summary: Snippet;
		/** How many filters of the drawer are on. */
		active: number;
		/** How many results they leave, for the button that closes the drawer. */
		results: number;
		/** Whether anything, the search included, filters the list. */
		filtered: boolean;
		onreset: () => void;
		/** Framed on a computer. */
		card?: boolean;
	} = $props();

	const uid = $props.id();
	let open = $state(false);

	// While the server answers, the former number is not the one of what is chosen.
	const waiting = $derived(navigating.to !== null && navigating.to.url.pathname === untrack(address).pathname);
	const seeResults = $derived(
		waiting ? 'Voir les résultats' : results === 0 ? 'Aucun résultat' : results === 1 ? 'Voir le résultat' : `Voir les ${results} résultats`
	);
</script>

<div class="mb-4 lg:mb-6 {card ? 'lg:rounded-lg lg:border lg:border-border-card lg:bg-background lg:p-4' : ''}">
	<div class="flex items-center gap-3 lg:flex-wrap lg:items-end lg:gap-4">
		{@render search?.(`${uid}-bar`)}
		<button
			type="button"
			onclick={() => (open = true)}
			aria-haspopup="dialog"
			class="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-border-input bg-background px-4 text-sm font-medium text-foreground lg:hidden"
		>
			<SlidersHorizontal size={16} aria-hidden="true" />
			{active > 0 ? `Filtres (${active})` : 'Filtres'}
		</button>
		<div class="hidden lg:contents">{@render fields(`${uid}-bar`)}</div>
	</div>
	<div class="mt-1 flex items-center justify-between gap-3 text-sm text-muted-foreground lg:mt-3">
		<div aria-live="polite" class="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
			{@render summary()}
		</div>
		<ResetFilters shown={filtered} {onreset} />
	</div>
</div>

<Drawer bind:isOpen={open} label="Filtres">
	<div class="flex flex-col gap-4">
		<div class="sticky top-0 z-10 -mx-4 -mt-4 flex items-center gap-3 bg-background px-4 pt-4 pb-1">
			<h2 class="mr-auto text-lg font-semibold text-foreground">Filtres</h2>
			<ResetFilters shown={filtered} {onreset} />
			<button
				type="button"
				onclick={() => (open = false)}
				aria-label="Fermer"
				class="-mr-1 shrink-0 cursor-pointer rounded-md p-3 text-foreground transition-colors hover:bg-muted"
			>
				<X class="size-5" aria-hidden="true" />
			</button>
		</div>
		{@render fields(`${uid}-drawer`)}
		<div data-drawer-end>
			<button
				type="button"
				onclick={() => (open = false)}
				aria-busy={waiting}
				class="min-h-11 w-full cursor-pointer rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background"
			>
				{seeResults}
			</button>
		</div>
	</div>
</Drawer>

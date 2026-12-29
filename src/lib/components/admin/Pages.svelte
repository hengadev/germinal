<script lang="ts">
	// « Précédent », « Page 1 sur 3 », « Suivant », under a list cut into pages. The page is in
	// the address: `href` says where each one is.
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';

	let { page, pageCount, href }: { page: number; pageCount: number; href: (page: number) => string } = $props();
</script>

{#snippet step(to: number, off: boolean, label: string)}
	<a
		href={href(to)}
		aria-disabled={off || undefined}
		tabindex={off ? -1 : undefined}
		class="inline-flex min-h-11 items-center gap-1 px-3 sm:px-4 py-2 border border-border-input rounded-lg text-sm text-foreground-alt hover:text-foreground lg:min-h-0 {off ? 'pointer-events-none opacity-50' : ''}"
	>
		{#if label === 'Précédent'}<ChevronLeft size={16} />{/if}
		{label}
		{#if label === 'Suivant'}<ChevronRight size={16} />{/if}
	</a>
{/snippet}

{#if pageCount > 1}
	<nav aria-label="Pages" class="mt-6 flex items-center justify-between gap-2">
		{@render step(page - 1, page <= 1, 'Précédent')}
		<span class="text-center text-sm text-muted-foreground">Page {page} sur {pageCount}</span>
		{@render step(page + 1, page >= pageCount, 'Suivant')}
	</nav>
{/if}

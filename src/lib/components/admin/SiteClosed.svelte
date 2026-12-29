<script lang="ts">
	/**
	 * Said on every page of the Admin app while the public site is closed. « Rouvrir » leads to
	 * the switch; there is none when the server's settings keep the site closed.
	 */
	import { TriangleAlert } from '@lucide/svelte';

	let {
		forced,
		look
	}: {
		forced: boolean;
		/** In the side menu, in its narrow form, or under the header of a phone. */
		look: 'menu' | 'narrow' | 'line';
	} = $props();

	const HREF = '/admin/settings#maintenance';
	const SAID = 'Le site est fermé au public';
	const TINT = 'bg-amber-50 text-amber-900 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800';
</script>

{#if look === 'narrow'}
	{#if forced}
		<span role="img" aria-label={SAID} title={SAID} class="mx-auto mt-3 flex w-11 h-11 items-center justify-center rounded-lg border {TINT}">
			<TriangleAlert size={20} />
		</span>
	{:else}
		<a href={HREF} aria-label="{SAID}. Rouvrir" title="{SAID}. Rouvrir" class="mx-auto mt-3 flex w-11 h-11 items-center justify-center rounded-lg border {TINT}">
			<TriangleAlert size={20} />
		</a>
	{/if}
{:else}
	<div
		class="text-sm {TINT} {look === 'line'
			? 'lg:hidden flex-shrink-0 flex items-center justify-between gap-3 min-h-11 px-4 border-b'
			: 'mx-4 mt-3 rounded-lg border px-3 py-2'}"
	>
		<p class="font-medium">{SAID}</p>
		{#if !forced}
			<a href={HREF} class="inline-flex shrink-0 items-center font-medium underline underline-offset-4 {look === 'line' ? 'min-h-11' : 'min-h-8'}">
				Rouvrir
			</a>
		{/if}
	</div>
{/if}

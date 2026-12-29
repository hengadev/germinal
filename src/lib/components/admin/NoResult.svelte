<script lang="ts">
	// A list that the search and the filters have emptied, and the way out of it.
	let { onreset }: { onreset: () => void } = $props();
</script>

<div class="rounded-lg border border-border-card bg-background p-12 text-center">
	<p role="status" class="text-foreground-alt">Aucun résultat pour ces filtres.</p>
	<button
		type="button"
		onclick={onreset}
		class="mt-2 min-h-11 cursor-pointer text-sm font-medium text-foreground underline underline-offset-4 hover:opacity-80"
	>
		Tout afficher
	</button>
</div>

<script lang="ts">
	// « Réinitialiser », shown once something is filtered. Its place is kept, so that nothing
	// moves when it comes or goes.
	let { shown, onreset }: { shown: boolean; onreset: () => void } = $props();
</script>

<span class="inline-flex h-11 w-28 shrink-0 items-center justify-end lg:h-9">
	{#if shown}
		<button
			type="button"
			onclick={onreset}
			class="min-h-11 cursor-pointer text-sm font-medium text-foreground underline underline-offset-4 hover:opacity-80 lg:min-h-9"
		>
			Réinitialiser
		</button>
	{/if}
</span>

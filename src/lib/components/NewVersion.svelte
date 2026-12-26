<script lang="ts">
	/** Says on a screen that stays open for hours that a new version waits for a tap. */
	let { onreload }: { onreload: () => void } = $props();
</script>

<span class="flex h-5 items-center gap-1 text-[11px] whitespace-nowrap text-foreground-alt">
	<!-- On the smallest phones, one word less: the line never takes a second row. -->
	<span>Nouvelle version<span class="max-[359px]:sr-only">&nbsp;disponible.</span></span>
	<!-- Its target covers what is above, for a thumb. -->
	<button
		type="button"
		onclick={onreload}
		class="relative font-semibold text-foreground underline underline-offset-2 before:absolute before:-inset-x-2 before:-top-6 before:bottom-0"
	>
		Recharger
	</button>
</span>

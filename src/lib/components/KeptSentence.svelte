<script lang="ts">
	/**
	 * A sentence that has several wordings: the place kept is that of the longest,
	 * at whatever width, so that nothing moves from one to another.
	 */
	let { text, wordings }: { text: string; wordings: string[] } = $props();
</script>

<span class="grid *:[grid-area:1/1]">
	{#each wordings as wording (wording)}
		<!-- Drawn by the style sheet: these are nobody's to read. -->
		<span class="invisible before:content-[attr(data-wording)]" data-wording={wording} aria-hidden="true"></span>
	{/each}
	<span>{text}</span>
</span>

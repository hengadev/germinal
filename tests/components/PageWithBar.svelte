<!-- A page with a bar that sticks to the bottom, as « Enregistrer » of an Event does. -->
<script lang="ts">
	import { raisesToasts } from '#lib/components/toast/bars.svelte.ts';

	let { shown }: { shown: boolean } = $props();
</script>

{#if shown}
	<div data-bar {@attach raisesToasts}>Enregistrer</div>
{/if}

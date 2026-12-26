<!--
	Why the form of a sheet was not saved, just above its button. Its place is kept: when the
	message comes or goes, nothing moves. A sheet can use this place to say what its button does:
	the message then stands in for that text.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let { message, children }: { message: string | null; children?: Snippet } = $props();
</script>

<p
	class="-mt-1.5 mb-1.5 grid min-h-5 text-sm leading-5 max-[374px]:text-xs max-[374px]:leading-5 *:[grid-area:1/1]"
>
	{#if children}<span class="text-foreground-alt {message ? 'invisible' : ''}">{@render children()}</span>{/if}
	{#if message}<span role="alert" class="font-medium text-red-700 dark:text-red-300">{message}</span>{/if}
</p>

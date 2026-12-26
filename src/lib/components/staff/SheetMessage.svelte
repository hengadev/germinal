<!--
	Why the form of a sheet was not saved, just above its button. Its place is kept: when the
	message comes or goes, nothing moves.
-->
<script lang="ts">
	let { message }: { message: string | null } = $props();
</script>

<p
	class="-mt-1.5 mb-1.5 min-h-5 text-sm leading-5 font-medium text-red-700 max-[374px]:text-xs max-[374px]:leading-5 dark:text-red-300"
>
	{#if message}<span role="alert">{message}</span>{/if}
</p>

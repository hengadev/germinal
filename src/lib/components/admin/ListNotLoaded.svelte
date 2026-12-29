<script lang="ts">
	/** In place of a list that could not be read: an empty one would say that there is nothing. */
	import SendButton from './SendButton.svelte';

	let { text, retry, class: look = '' }: { text: string; retry: () => Promise<unknown>; class?: string } = $props();

	let busy = $state(false);

	async function again() {
		busy = true;
		await retry().finally(() => (busy = false));
	}
</script>

<div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm {look}">
	<p role="alert" class="text-red-700 dark:text-red-300">{text}</p>
	<SendButton type="button" {busy} doing="Chargement…" onclick={again} class="min-h-11 font-medium text-foreground underline underline-offset-2">
		Réessayer
	</SendButton>
</div>

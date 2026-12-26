<!-- Asks for a toast from an effect, as the page of Équipe did. `onask` counts how many times. -->
<script lang="ts">
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';

	let { said, onask }: { said: string; onask: () => void } = $props();

	const toast = getToastContext();

	$effect(() => {
		onask();
		toast.success('Succès', said);
	});
</script>

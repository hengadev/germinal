<script lang="ts">
	import Toast from "./Toast.svelte";
	import { getToastContext } from "./state.svelte";

	/** How far from the bottom: above the bottom bar, on a phone. */
	let { bottomOffset = "1rem" }: { bottomOffset?: string } = $props();

	let toastState = getToastContext();
</script>

<div
	role="status"
	style:bottom={bottomOffset}
	class="fixed right-4 z-[9999] flex max-w-[calc(100vw-2rem)] flex-col-reverse gap-2 pointer-events-none"
>
	{#each toastState.toasts as toast (toast.id)}
		<div class="pointer-events-auto">
			<Toast {toast} />
		</div>
	{/each}
</div>

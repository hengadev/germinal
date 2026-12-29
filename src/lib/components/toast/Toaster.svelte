<script lang="ts">
	import Toast from "./Toast.svelte";
	import { getToastContext } from "./state.svelte";
	import type { Toast as Shown } from "./types";

	/** How far from the bottom on a phone: above the bottom bar. In the corner on a computer. */
	let { bottomOffset = "1rem" }: { bottomOffset?: string } = $props();

	let toastState = getToastContext();

	const errors = $derived(toastState.toasts.filter((toast) => toast.level === "error"));
	const others = $derived(toastState.toasts.filter((toast) => toast.level !== "error"));
</script>

<!-- One stack to look at, where the two areas mix (`contents`, and the place of each toast), and
     two to listen to: what went wrong is said at once. Always there, even empty: a screen reader
     only says what comes into an area it already knows. Each toast is read alone. -->
{#snippet area(role: "status" | "alert", toasts: Shown[])}
	<div {role} aria-atomic="false" class="contents">
		{#each toasts as toast (toast.id)}
			<div class="pointer-events-auto" style:order={toast.place}>
				<Toast {toast} />
			</div>
		{/each}
	</div>
{/snippet}

<div
	style:--toasts-bottom={bottomOffset}
	class="fixed right-4 bottom-[var(--toasts-bottom)] z-[9999] flex max-w-[calc(100vw-2rem)] flex-col-reverse gap-2 pointer-events-none lg:bottom-4"
>
	{@render area("status", others)}
	{@render area("alert", errors)}
</div>

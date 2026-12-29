<script lang="ts">
	import { afterNavigate, beforeNavigate } from "$app/navigation";
	import Toast from "./Toast.svelte";
	import { takenByBars } from "./bars.svelte";
	import { getToastContext } from "./state.svelte";
	import type { Toast as Shown } from "./types";

	let {
		bottomOffset = "1rem",
		errorsAtTop = false,
	}: {
		/** How far from the bottom on a phone: above the bottom bar. In the corner on a computer. */
		bottomOffset?: string;
		/** At the door, what is tapped is at the bottom of the screen: errors show under the header. */
		errorsAtTop?: boolean;
	} = $props();

	let toastState = getToastContext();

	const errors = $derived(toastState.toasts.filter((toast) => toast.level === "error"));
	const others = $derived(toastState.toasts.filter((toast) => toast.level !== "error"));
	const bars = $derived(takenByBars());

	// A change of page takes away the errors of the page that is left. Not a filter, a search
	// or a tab, which only rewrite the address.
	let leave = () => {};
	beforeNavigate(() => {
		leave = toastState.errorsOfThisPage();
	});
	afterNavigate(({ from, to, shallow }) => {
		if (!shallow && from && to && from.url.pathname !== to.url.pathname) leave();
	});
</script>

<!-- One stack to look at, where the two areas mix (`contents`, and the place of each toast), and
     two to listen to: what went wrong is said at once. Always there, even empty: a screen reader
     only says what comes into an area it already knows. Each toast is read alone. -->
{#snippet area(role: "status" | "alert", toasts: Shown[], look: string, stacked: boolean)}
	<div {role} aria-atomic="false" class={look}>
		{#each toasts as toast (toast.id)}
			<div class="pointer-events-auto" style:order={stacked ? toast.place : undefined}>
				<Toast {toast} />
			</div>
		{/each}
	</div>
{/snippet}

<div
	style:--toasts-bottom={bottomOffset}
	style:bottom={bars ? `calc(${bars}px + 0.5rem)` : undefined}
	class="fixed right-4 bottom-[var(--toasts-bottom)] z-[9999] flex max-w-[calc(100vw-2rem)] flex-col-reverse gap-2 pointer-events-none lg:bottom-4"
>
	{@render area("status", others, "contents", true)}
	{#if !errorsAtTop}{@render area("alert", errors, "contents", true)}{/if}
</div>

<!-- The newest first. No higher than what stays above the first guest of the list; the others
     are reached by scrolling, or once this one is closed. -->
{#if errorsAtTop}
	{@render area(
		"alert",
		errors.toReversed(),
		"fixed right-4 top-[calc(4rem+env(safe-area-inset-top))] z-[9999] flex max-h-40 max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto *:shrink-0 lg:top-4",
		false,
	)}
{/if}

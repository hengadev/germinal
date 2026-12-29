<script lang="ts">
	/**
	 * Says that the page asked for is on its way, once it takes long enough to be wondered about:
	 * until it is there, the page on screen stays and nothing else moves.
	 */
	import { beforeNavigate } from '$app/navigation';
	import { navigating } from '$app/state';

	/** `asked`: a page is waited for before SvelteKit is told, as in the Staff app. */
	let { asked = false }: { asked?: boolean } = $props();

	// An address that a page writes for itself: `navigating` does not tell it from the others.
	let shallow = $state(false);
	beforeNavigate((navigation) => {
		shallow = navigation.shallow;
	});

	// Nor what a form does, which its button says. A file to download is never said to have come.
	const waiting = $derived(
		asked || (Boolean(navigating.to) && !shallow && !navigating.willUnload && navigating.type !== 'form')
	);
	let late = $state(false);

	$effect(() => {
		if (!waiting) return;
		const timer = setTimeout(() => (late = true), 300);
		return () => {
			clearTimeout(timer);
			late = false;
		};
	});
</script>

<!-- Over the windows, the messages and the scanner. -->
{#if late}
	<div
		class="pointer-events-none fixed inset-x-0 top-0 z-[10010] h-[3px] overflow-hidden bg-foreground/15"
		role="progressbar"
		aria-label="Chargement de la page"
	>
		<div class="sweep h-full w-2/5 bg-foreground"></div>
	</div>
{/if}

<style>
	.sweep {
		animation: sweep 1.1s ease-in-out infinite;
	}
	@keyframes sweep {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(250%);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.sweep {
			width: 100%;
			animation: none;
		}
	}
</style>

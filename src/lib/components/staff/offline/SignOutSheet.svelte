<script lang="ts">
	/**
	 * Asked before signing out with arrivals that could not be sent: they would be lost with
	 * the session. Drawn once, for all the buttons that sign out.
	 */
	import { fade, fly } from 'svelte/transition';
	import { LoaderCircle } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import SheetMessage from '#lib/components/staff/SheetMessage.svelte';
	import { holdTab } from '#lib/actions/hold-tab.ts';
	import { signingOut, signOutAnyway, staySignedIn } from '#lib/staff/offline/sign-out.svelte.ts';

	const uid = $props.id();
	const open = $derived(signingOut.lost > 0);

	let stayButton = $state<HTMLButtonElement | null>(null);
	$effect(() => {
		if (open) stayButton?.focus();
	});

	const BUTTON =
		'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border px-4 text-base font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60';
</script>

{#if open}
	<div
		class="fixed inset-0 z-[69] bg-black/50"
		transition:fade={{ duration: motion(150) }}
		onclick={staySignedIn}
		aria-hidden="true"
		data-no-swipe
	></div>
	<div
		{@attach holdTab}
		role="dialog"
		aria-modal="true"
		aria-labelledby="{uid}-title"
		aria-describedby="{uid}-text"
		tabindex="-1"
		class="back-office fixed inset-x-0 bottom-0 z-[70] mx-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-border-card bg-background p-4 pb-8 shadow-lg"
		transition:fly={{ y: 320, duration: motion(250), easing: cubicOut }}
		onkeydown={(event) => event.key === 'Escape' && staySignedIn()}
		data-no-swipe
	>
		<div class="mx-auto mb-3 h-1 w-10 rounded-full bg-border-card" aria-hidden="true"></div>
		<h2 id="{uid}-title" class="text-xl font-semibold text-foreground">Se déconnecter</h2>
		<p id="{uid}-text" class="mt-2 mb-4 text-base text-foreground">
			{signingOut.lost === 1
				? '1 arrivée n’a pas été envoyée et sera perdue.'
				: `${signingOut.lost} arrivées n’ont pas été envoyées et seront perdues.`}
		</p>
		<SheetMessage message={signingOut.failure} />
		<div class="flex flex-col gap-2">
			<button
				bind:this={stayButton}
				type="button"
				onclick={staySignedIn}
				class="{BUTTON} border-foreground bg-foreground text-background hover:bg-foreground/85"
			>
				Rester connecté·e
			</button>
			<button
				type="button"
				onclick={signOutAnyway}
				disabled={signingOut.leaving}
				aria-busy={signingOut.leaving}
				class="{BUTTON} border-border-card text-red-700 hover:bg-muted dark:text-red-300"
			>
				{#if signingOut.leaving}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />{/if}
				Se déconnecter quand même
			</button>
		</div>
	</div>
{/if}

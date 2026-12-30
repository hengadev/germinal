<script lang="ts">
	/**
	 * A Balance that is settled: a solid black pill, and who and when — no
	 * method. For a minute, « Annuler » stays next to it for whoever settled
	 * it. It then goes away without moving anything: its place is kept, and
	 * the keyboard, if it was there, goes to the card's ⋮.
	 */
	import { Check, LoaderCircle, Undo2 } from '@lucide/svelte';
	import type { DayGuestParty } from '#lib/server/services/day-guest-list.ts';
	import { hourOf, PARIS } from '#lib/utils/french-dates.ts';
	import { canUndoOwn } from './own-undo.svelte.ts';
	import { focusParty } from '#lib/actions/focus-back.ts';
	import { untrack } from 'svelte';

	let {
		party,
		timeZone,
		canUndo = false,
		busy = false,
		onundo
	}: {
		party: DayGuestParty;
		timeZone?: string;
		/** « Annuler » is here at any time: this person corrects mistakes, and has no ⋮ to do it from. */
		canUndo?: boolean;
		busy?: boolean;
		onundo: () => void;
	} = $props();

	let button = $state<HTMLButtonElement | null>(null);

	// Before « Annuler » is hidden: what cannot be seen loses the keyboard to the top of the page.
	$effect.pre(() => {
		if (canUndo || canUndoOwn(party)) return;
		untrack(() => {
			if (button && document.activeElement === button) focusParty(party.id!, '[data-party-menu]');
		});
	});
</script>

<div class="mt-1.5 flex flex-wrap items-center gap-1.5">
	<span
		class="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-foreground bg-foreground px-2.5 text-sm font-semibold text-background"
	>
		<Check size={14} aria-hidden="true" /> Solde réglé
	</span>
	{#if canUndo || party.ownUndoLeft !== undefined}
		<!-- As high as the pill, but 44 px to the finger. -->
		<button
			bind:this={button}
			data-unsettle
			type="button"
			onclick={onundo}
			disabled={busy}
			aria-busy={busy}
			aria-label="Annuler le règlement de {party.guestName}"
			class="relative inline-flex min-h-7 items-center gap-1.5 rounded-full border border-foreground bg-background px-2.5 text-sm font-medium text-foreground transition-colors before:absolute before:-inset-2 hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-60 {canUndo ||
			canUndoOwn(party)
				? ''
				: 'invisible'}"
		>
			{#if busy}<LoaderCircle size={14} class="animate-spin" aria-hidden="true" />
			{:else}<Undo2 size={14} aria-hidden="true" />{/if}
			Annuler
		</button>
	{/if}
</div>
<p class="mt-1 text-xs text-foreground-alt">
	par {party.balanceSettledByName ?? '—'} à {hourOf(party.balanceSettledAt!, timeZone ?? PARIS)}
	{#if party.ownUndoLeft !== undefined}
		<span class={canUndoOwn(party) ? '' : 'invisible'}>· à annuler dans la minute</span>
	{/if}
</p>

<script lang="ts">
	/**
	 * « Retirer Ana Rivière ? » : la seule question avant d'enlever un groupe ajouté sur
	 * place par erreur. Le serveur décide qui le peut, et refuse tant que le règlement
	 * n'est pas annulé ; sa raison vient au-dessus du bouton, à sa place gardée.
	 */
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { fade, fly } from 'svelte/transition';
	import { LoaderCircle, UserX, X } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import SheetMessage from '#lib/components/staff/SheetMessage.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import type { RemovalResult } from '#lib/server/services/spot-parties.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { refreshPage } from '#lib/staff/offline/pages.ts';
	import { refreshSnapshot } from '#lib/staff/offline/snapshot-store.ts';
	import { holdTab } from '#lib/actions/hold-tab.ts';
	import { removePartyForm, closeRemoveParty, type RemovePartyTarget } from './remove-party.svelte';

	const toast = getToastContext();
	let sheetEl = $state<HTMLElement | null>(null);
	let submitting = $state(false);
	/** Why the last try did nothing: refused, or without an answer. */
	let error = $state<string | null>(null);

	const target = $derived(removePartyForm.target);
	const title = $derived(`Retirer ${target?.guestName} ?`);

	$effect(() => {
		if (removePartyForm.target) {
			error = null;
			sheetEl?.focus();
		}
	});

	/** The answer may come once the sheet is closed, or opened on another party. */
	const stillAsked = (sent: RemovePartyTarget) => removePartyForm.target?.reservationId === sent.reservationId;

	const BTN =
		'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
</script>

{#if target}
	<div
		class="fixed inset-0 z-[59] bg-black/50"
		transition:fade={{ duration: motion(150) }}
		onclick={closeRemoveParty}
		aria-hidden="true"
		data-no-swipe
	></div>
	<div
		bind:this={sheetEl}
		{@attach holdTab}
		role="dialog"
		aria-modal="true"
		aria-label={title}
		tabindex="-1"
		class="fixed inset-x-0 bottom-0 z-[60] mx-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-border-card bg-background p-4 [@media(display-mode:standalone)]:pb-8 shadow-lg"
		transition:fly={{ y: 320, duration: motion(250), easing: cubicOut }}
		onkeydown={(event) => event.key === 'Escape' && closeRemoveParty()}
		data-no-swipe
	>
		<header class="mb-3 flex items-center justify-between gap-3">
			<h2 class="min-w-0 text-lg font-semibold break-words text-foreground">{title}</h2>
			<button
				type="button"
				onclick={closeRemoveParty}
				aria-label="Fermer"
				class="min-h-11 min-w-11 shrink-0 rounded-full text-foreground hover:bg-muted"
			>
				<X size={20} aria-hidden="true" />
			</button>
		</header>

		<p class="mb-4 text-sm text-foreground">
			{target.quantity === 1 ? 'La place sera libérée.' : `Les ${target.quantity} places seront libérées.`}
		</p>

		<form
			method="POST"
			action="?/removeParty"
			use:enhance={() => {
				const sent = target;
				submitting = true;
				error = null;
				return async ({ result, update }) => {
					if (result.type === 'redirect') return update();
					const lost = requestFailure(result);
					if (result.type === 'success') {
						const removed = result.data?.removed as RemovalResult & { ok: true };
						if (stillAsked(sent)) closeRemoveParty();
						submitting = false;
						toast[removed.alreadyRemoved ? 'info' : 'success'](removed.guestName ?? sent.guestName, removed.message);
						// The phone's copy of the Day had the party.
						void refreshSnapshot(page.params.id ?? '');
						await refreshPage(toast);
						return;
					}
					const why = lost ?? (result.type === 'failure' ? String(result.data?.error) : null);
					if (stillAsked(sent)) error = why;
					else toast.error(sent.guestName, why!);
					submitting = false;
					// A colleague may have been faster: the list says how the party stands now.
					if (!lost) await refreshPage();
				};
			}}
		>
			<input type="hidden" name="reservationId" value={target.reservationId} />
			<SheetMessage message={error} />
			<button type="submit" disabled={submitting} class="{BTN} border-red-600 bg-red-600 text-white hover:bg-red-700">
				{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
				{:else}<UserX size={16} aria-hidden="true" />{/if}
				Retirer
			</button>
		</form>
	</div>
{/if}

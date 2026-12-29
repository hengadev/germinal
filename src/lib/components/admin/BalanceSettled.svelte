<script lang="ts">
	/**
	 * Who settled the Balance and when, with « Annuler » for a mistake,
	 * whenever it is found. Asks once, in a window.
	 */
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { BadgeCheck } from '@lucide/svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { settleTimeLabel } from '#lib/components/staff/arrivees/helpers.ts';
	import { again, sending } from '#lib/utils/sending.svelte.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { backOnDoorCardFr } from '#lib/utils/deposit-refund.ts';
	import { formatSeatingDate } from '#lib/utils/event-time.ts';

	let {
		settledAt,
		settledByName,
		undoes,
		currency,
		timeZone
	}: {
		settledAt: string;
		settledByName: string | null;
		/** What it would put back, in cents: collected on the terminal, and paid by gift card at the
		 * door. Null when it can no longer be undone: the booking is cancelled. */
		undoes: { collected: number; giftCard: number } | null;
		currency: string;
		timeZone: string;
	} = $props();

	const toast = getToastContext();
	let isOpen = $state(false);

	const when = $derived(
		`${formatSeatingDate(settledAt, timeZone, 'fr', { day: 'numeric', month: 'long' })} à ${settleTimeLabel(new Date(settledAt), timeZone)}`
	);
	const money = (cents: number) => formatCurrency(cents, currency, 'fr-FR');

	const undo = sending({
		says: again('Réessayez : ce ne sera fait qu’une fois.'),
		refusal: 'Le règlement n’a pas pu être annulé.',
		done: ({ message }) => {
			isOpen = false;
			toast.success('Solde', message ?? '');
		},
		failed: async ({ text }, answer) => {
			if (!answer?.outdated) return;
			// This line is about another settlement by now, or gone.
			isOpen = false;
			toast.warning('Solde', text);
			await refreshAll();
			return true;
		}
	});

	const BTN =
		'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
</script>

<div class="flex items-center gap-2 text-sm text-foreground">
	<BadgeCheck size={16} class="shrink-0 text-green-600" aria-hidden="true" />
	<p>
		Solde réglé le {when}{settledByName ? ` par ${settledByName}` : ''}
		{#if undoes}
			·
			<button
				type="button"
				onclick={() => {
					undo.clear();
					isOpen = true;
				}}
				aria-label="Annuler le règlement du solde"
				class="-my-3 inline-flex min-h-11 min-w-11 items-center font-medium underline underline-offset-2"
			>Annuler</button>
		{/if}
	</p>
</div>

{#if undoes}
<Modal bind:isOpen title={'Annuler le règlement du solde\u00a0?'}>
	<form method="POST" action="?/undoSettleBalance" class="text-sm text-foreground" use:enhance={undo.enhance}>
		<input type="hidden" name="settledAt" value={settledAt} />
		<p>{money(undoes.collected + undoes.giftCard)} seront de nouveau à régler sur place.</p>
		{#if undoes.giftCard > 0}
			<p class="mt-1">{backOnDoorCardFr(undoes.giftCard, currency)}</p>
		{/if}
		<!-- Its place is kept: the buttons do not move. -->
		<SendProblem problem={undo.problem} place="my-3 min-h-15 font-medium sm:min-h-10" />
		<div class="flex justify-end gap-2">
			<button type="button" onclick={() => (isOpen = false)} class="{BTN} border border-border-input text-foreground hover:bg-muted">Retour</button>
			<SendButton busy={undo.busy} doing="Enregistrement…" class="{BTN} bg-foreground text-background hover:opacity-90">Annuler le règlement</SendButton>
		</div>
	</form>
</Modal>
{/if}

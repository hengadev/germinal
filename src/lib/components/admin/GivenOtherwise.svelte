<script lang="ts">
	/**
	 * « C’est rendu »: closes an amount that a gift card could not take back,
	 * once a person has given it back by another means. Asks once, in a window.
	 */
	import { enhance } from '$app/forms';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';

	let {
		reservationId,
		guestName,
		amount,
		upTo,
		currency
	}: {
		reservationId: string;
		guestName: string;
		/** In cents. */
		amount: number;
		/** Which amount it is: pressed twice, it counts once. */
		upTo: number;
		currency: string;
	} = $props();

	const toast = getToastContext();
	let isOpen = $state(false);
	let submitting = $state(false);
	/** Why the last try did nothing: refused, or without an answer. */
	let error = $state<string | null>(null);

	const BTN =
		'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
</script>

<button
	type="button"
	onclick={() => {
		error = null;
		isOpen = true;
	}}
	class="{BTN} border border-border-input bg-background whitespace-nowrap text-foreground hover:bg-muted"
>
	C’est rendu
</button>

<Modal
	bind:isOpen
	title="{formatCurrency(amount, currency, 'fr-FR')} rendus à {guestName} autrement que sur sa carte cadeau ?"
>
	<form
		method="POST"
		action="?/givenOtherwise"
		class="text-left whitespace-normal"
		use:enhance={() => {
			submitting = true;
			error = null;
			return async ({ result, update }) => {
				submitting = false;
				const answer = 'data' in result ? (result.data as { message?: string; error?: string } | undefined) : undefined;
				error = requestFailure(result, 'Réessayez : ce ne sera compté qu’une fois.') ?? answer?.error ?? null;
				if (error) return;
				isOpen = false;
				toast.success('C’est rendu', answer?.message ?? '');
				await update();
			};
		}}
	>
		<input type="hidden" name="reservationId" value={reservationId} />
		<input type="hidden" name="upTo" value={upTo} />
		<!-- Two lines are kept for the refusal: the buttons do not move. -->
		<p class="mb-3 min-h-10 text-sm leading-5 font-medium text-red-700 dark:text-red-300" role="alert">{error ?? ''}</p>
		<div class="flex justify-end gap-2">
			<button type="button" onclick={() => (isOpen = false)} class="{BTN} border border-border-input text-foreground hover:bg-muted">Retour</button>
			<button type="submit" disabled={submitting} class="{BTN} bg-foreground text-background hover:opacity-90">Confirmer</button>
		</div>
	</form>
</Modal>

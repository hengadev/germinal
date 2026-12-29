<script lang="ts">
	/**
	 * « C’est rendu »: closes an amount that a gift card could not take back,
	 * once a person has given it back by another means. Asks once, in a window.
	 */
	import { enhance } from '$app/forms';
	import Modal from '#lib/components/ui/Modal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { again, sending } from '#lib/utils/sending.svelte.ts';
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
	const give = sending({
		says: again('Réessayez : ce ne sera compté qu’une fois.'),
		done: ({ message }) => {
			isOpen = false;
			toast.success('C’est rendu', message ?? '');
		}
	});

	const BTN =
		'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
</script>

<button
	type="button"
	onclick={() => {
		give.clear();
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
		use:enhance={give.enhance}
	>
		<input type="hidden" name="reservationId" value={reservationId} />
		<input type="hidden" name="upTo" value={upTo} />
		<!-- Its place is kept: the buttons do not move. -->
		<SendProblem problem={give.problem} place="mb-3 min-h-15 font-medium sm:min-h-10" />
		<div class="flex justify-end gap-2">
			<button type="button" onclick={() => (isOpen = false)} class="{BTN} border border-border-input text-foreground hover:bg-muted">Retour</button>
			<SendButton busy={give.busy} doing="Enregistrement…" class="{BTN} bg-foreground text-background hover:opacity-90">Confirmer</SendButton>
		</div>
	</form>
</Modal>

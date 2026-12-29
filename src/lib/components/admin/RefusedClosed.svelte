<script lang="ts">
	/**
	 * « C’est rendu » on a refund that Stripe refused and will never make: an Admin says how it
	 * ended, and the alert goes (closeRefusedRefund). It records, it moves no money. Nothing is
	 * written before one of the two answers of its window.
	 */
	import { onDestroy, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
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
		currency,
		trigger = true,
		isOpen = $bindable(false)
	}: {
		reservationId: string;
		guestName: string;
		/** In cents. */
		amount: number;
		/** Which amount it is: pressed twice, it counts once. */
		upTo: number;
		currency: string;
		/** False when the page has the button elsewhere, and opens the window itself. */
		trigger?: boolean;
		isOpen?: boolean;
	} = $props();

	const toast = getToastContext();
	let pressed = $state<FormDataEntryValue | null>(null);
	let gone = false;
	const close = sending({
		says: again('Réessayez : ce ne sera compté qu’une fois.'),
		before: ({ formData }) => {
			pressed = formData.get('how');
		},
		done: ({ message }) => {
			isOpen = false;
			toast.success(pressed === 'otherwise' ? 'C’est rendu' : 'C’est noté', message ?? '');
		},
		failed: async (problem, answer) => {
			if (!answer) return;
			// The window and its row say what is true now.
			await refreshAll();
			await tick();
			if (!gone) return;
			toast.warning('Remboursement', problem.text, 10_000);
			return true;
		}
	});

	$effect(() => {
		if (isOpen) close.clear();
	});
	onDestroy(() => {
		gone = true;
		isOpen = false;
	});

	const BTN =
		'inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50';
</script>

{#if trigger}
	<button
		type="button"
		onclick={() => (isOpen = true)}
		class="{BTN} border border-border-input bg-background whitespace-nowrap text-foreground hover:bg-muted"
	>
		C’est rendu
	</button>
{/if}

<Modal bind:isOpen held={close.busy} title="{formatCurrency(amount, currency, 'fr-FR')} à rendre à {guestName} : comment est-ce réglé ?">
	<form method="POST" action="?/closeRefused" class="text-left whitespace-normal" use:enhance={close.enhance}>
		<input type="hidden" name="reservationId" value={reservationId} />
		<input type="hidden" name="upTo" value={upTo} />
		<div class="mb-3 space-y-2 text-sm text-foreground-alt">
			<p><strong class="font-semibold text-foreground">Rendu par un autre moyen</strong> : vous l’avez rendu vous-même (virement, espèces…). Ce montant ne sera plus proposé au remboursement.</p>
			<p><strong class="font-semibold text-foreground">Plus rien à rendre</strong> : la banque a réglé un litige, ou un geste est abandonné.</p>
			<p>L’application ne verse rien et n’écrit pas au client.</p>
		</div>
		<!-- Its place is kept: the buttons do not move. -->
		<SendProblem problem={close.problem} place="mb-3 min-h-15 font-medium sm:min-h-10" />
		<div class="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
			<button type="button" disabled={close.busy} onclick={() => (isOpen = false)} class="{BTN} border border-border-input text-foreground hover:bg-muted">Retour</button>
			<SendButton name="how" value="nothing" busy={close.busy && pressed === 'nothing'} disabled={close.busy} doing="Enregistrement…" class="{BTN} bg-foreground text-background hover:opacity-90">
				Plus rien à rendre
			</SendButton>
			<SendButton name="how" value="otherwise" busy={close.busy && pressed === 'otherwise'} disabled={close.busy} doing="Enregistrement…" class="{BTN} bg-foreground text-background hover:opacity-90">
				Rendu par un autre moyen
			</SendButton>
		</div>
	</form>
</Modal>

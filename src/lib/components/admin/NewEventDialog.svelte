<script lang="ts">
	// « Nouvel événement » (ADR 0010): one question, and the answer creates the Event.
	// Without `form` the window posts its own; a page that has text to send with the
	// answer names its form and action, and says when the answer came back.
	import { enhance } from '$app/forms';
	import Modal from '#lib/components/ui/Modal.svelte';
	import { again, sending as sender } from '#lib/utils/sending.svelte.ts';
	import SendProblem from './SendProblem.svelte';
	import PaymentWayChoices from './PaymentWayChoices.svelte';

	let {
		isOpen = $bindable(false),
		sending = $bindable(false),
		form,
		formaction,
	}: {
		isOpen?: boolean;
		/** An answer is on its way: a second click creates nothing more. */
		sending?: boolean;
		form?: string;
		formaction?: string;
	} = $props();

	const create = sender({
		says: again(),
		failed: () => {
			sending = false;
		},
	});
	$effect(() => {
		if (!isOpen) create.clear();
	});

	function once(_way: unknown, event: MouseEvent) {
		// Not `disabled`: a button disabled by its own click may not send its form.
		if (sending) event.preventDefault();
		else sending = true;
	}
</script>

<Modal bind:isOpen title="Nouvel événement" description="Comment vos clients paient-ils ? L’événement est créé pour cela.">
	<div aria-busy={sending} class={sending ? 'opacity-60' : ''}>
		{#if form}
			<PaymentWayChoices submits {form} {formaction} onpick={once} />
		{:else}
			<form method="POST" action="/admin/events?/createEvent" use:enhance={create.enhance}>
				<PaymentWayChoices submits onpick={once} />
			</form>
		{/if}
	</div>
	{#if !form}
		<!-- Its place is kept: a refusal moves nothing. -->
		<SendProblem problem={create.problem} place="mt-2 min-h-10 sm:min-h-5" />
	{/if}
	<div class="flex justify-end {form ? 'pt-4' : 'pt-2'}">
		<button
			type="button"
			onclick={() => (isOpen = false)}
			class="min-h-11 rounded-lg border border-border-input bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
		>
			Annuler
		</button>
	</div>
</Modal>

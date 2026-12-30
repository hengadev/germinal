<script lang="ts">
	// The three answers to « how do your clients pay? », as buttons: they create
	// an Event, or change how one is paid.
	import { PAYMENT_WAYS, type PaymentWay } from '#lib/utils/pricing.ts';
	import AnswerButton from './AnswerButton.svelte';

	let {
		current,
		submits = false,
		form,
		formaction,
		onpick,
	}: {
		/** The answer of today, marked. */
		current?: PaymentWay;
		/** The buttons send their form, as `payment`. */
		submits?: boolean;
		/** A form of the page, for buttons drawn outside it. */
		form?: string;
		formaction?: string;
		onpick: (way: PaymentWay, event: MouseEvent) => void;
	} = $props();

	const ANSWERS: Record<PaymentWay, { name: string; explanation: string }> = {
		online: { name: 'Tout en ligne', explanation: 'Ils paient tout en réservant. Rien à régler sur place.' },
		deposit: {
			name: 'Un acompte en ligne, le reste sur place',
			explanation: 'L’acompte se fixe dans l’événement\u00a0: 30\u00a0% au départ.',
		},
		on_site: { name: 'Tout sur place', explanation: 'Ils réservent sans payer.' },
	};
</script>

<div class="space-y-2">
	{#each PAYMENT_WAYS as way (way)}
		<AnswerButton
			{...ANSWERS[way]}
			type={submits ? 'submit' : 'button'}
			value={way}
			{form}
			{formaction}
			current={current === way}
			onclick={(event) => onpick(way, event)}
		/>
	{/each}
</div>

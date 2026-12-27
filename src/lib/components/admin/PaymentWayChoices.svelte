<script lang="ts">
	// The three answers to « how do your clients pay? », as buttons: they create
	// an Event, or change how one is paid.
	import { Check } from '@lucide/svelte';
	import { PAYMENT_WAYS, type PaymentWay } from '#lib/utils/pricing.ts';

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

	const uid = $props.id();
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
		<button
			type={submits ? 'submit' : 'button'}
			name="payment"
			value={way}
			{form}
			{formaction}
			aria-labelledby="{uid}-{way}-name"
			aria-describedby="{uid}-{way}-explanation"
			aria-current={current === way ? 'true' : undefined}
			onclick={(event) => onpick(way, event)}
			class="flex w-full items-center gap-3 rounded-lg border bg-background px-4 py-3 text-left text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none cursor-pointer {current ===
			way
				? 'border-foreground ring-1 ring-foreground'
				: 'border-border-input'}"
		>
			<span class="min-w-0 flex-1">
				<span id="{uid}-{way}-name" class="block text-sm font-semibold">{ANSWERS[way].name}</span>
				<span id="{uid}-{way}-explanation" class="block text-sm text-foreground-alt">{ANSWERS[way].explanation}</span>
			</span>
			{#if current === way}<Check size={18} class="shrink-0" aria-hidden="true" />{/if}
		</button>
	{/each}
</div>

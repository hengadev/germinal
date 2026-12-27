<script lang="ts">
	/**
	 * What was paid at the venue, said before a cancellation: what the terminal
	 * took stays to give back by hand, what a gift card paid goes back to it.
	 * Nothing when nothing was paid there.
	 */
	import { backOnDoorCardFr, collectedOnSiteFr, owedOtherwiseFr, type DoorCredit } from '#lib/utils/deposit-refund.ts';

	let {
		collected,
		door,
		currency,
		class: className = 'text-sm'
	}: {
		/** Collected on the terminal, in cents. */
		collected: number;
		door?: DoorCredit | null;
		currency: string;
		class?: string;
	} = $props();
</script>

{#if collected > 0}
	<p class="font-medium text-foreground tabular-nums {className}">{collectedOnSiteFr(collected, currency)}</p>
{/if}
{#if door && door.giftCard > 0}
	<p class="text-foreground tabular-nums {className}">{backOnDoorCardFr(door.giftCard, currency)}</p>
{/if}
{#if door && door.lost > 0}
	<p class="text-red-700 tabular-nums dark:text-red-300 {className}">
		{owedOtherwiseFr(door.giftCardRefusal, door.lost, currency)}
	</p>
{/if}

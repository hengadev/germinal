<script lang="ts">
	/**
	 * What a gift card can no longer take back of the amount being typed, said
	 * before confirming. Nothing for a Deposit that can go back where it came
	 * from; otherwise its place is kept while the amount changes.
	 */
	import { owedOtherwiseFr, splitRefund, type DepositHeld } from '#lib/utils/deposit-refund.ts';

	let {
		held,
		amount,
		currency
	}: {
		held: DepositHeld | null | undefined;
		/** In euros, as the fields hold it: null when empty, NaN when it is no amount. */
		amount: number | null;
		currency: string;
	} = $props();

	const owed = $derived(held ? splitRefund(held, Math.round((amount || 0) * 100)).otherwise : 0);
</script>

{#if held && held.lost > 0}
	<p class="text-xs text-red-700 tabular-nums dark:text-red-300 {owed > 0 ? '' : 'invisible'}">
		{owedOtherwiseFr(held.giftCardRefusal, owed, currency)}
	</p>
{/if}

<script lang="ts">
	/**
	 * « Suppléments »: every Extra of the Event with its quantity, 0 included,
	 * and what the change would make of the money, before the click.
	 */
	import { onDestroy } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { balanceRevisionLinesFr } from '#lib/utils/balance-due.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { maxExtraQuantity, quoteExtrasChange } from '#lib/utils/extras-change.ts';
	import type { ReservationExtraChoice } from '#lib/server/services/event-extras.ts';
	import { extrasForm, forgetExtras, typeExtra } from './extras-form.svelte.ts';

	let {
		reservation,
		extras
	}: {
		reservation: {
			id: string;
			status: string;
			isComp: boolean;
			quantity: number;
			currency: string;
			totalAmount: number;
			depositAmount: number | null;
			balanceSettledAmount: number;
			giftCardPaidAtDoor: number;
		};
		extras: ReservationExtraChoice[];
	} = $props();

	const toast = getToastContext();
	// The page is drawn twice: ids unique per copy.
	const uid = $props.id();

	const money = (cents: number) => formatCurrency(cents, reservation.currency, 'fr-FR');
	const open = $derived(reservation.status !== 'cancelled' && reservation.status !== 'expired');
	const max = $derived(maxExtraQuantity(reservation.quantity));
	const lines = $derived(
		extras.map((extra) => {
			const typed =
				extrasForm.reservationId === reservation.id && extra.extraId in extrasForm.typed
					? extrasForm.typed[extra.extraId]
					: extra.quantity;
			const valid = typed !== null && Number.isInteger(typed) && typed >= 0 && (typed <= max || typed <= extra.quantity);
			return { ...extra, typed, valid };
		})
	);
	const invalid = $derived(lines.some((line) => !line.valid));
	const changed = $derived(lines.some((line) => line.typed !== line.quantity));
	/** As typed; a field that holds no quantity counts as it was. */
	const after = $derived(lines.map((line) => ({ unitPrice: line.unitPrice, quantity: line.valid ? line.typed! : line.quantity })));
	const quote = $derived(
		quoteExtrasChange(
			{
				totalAmount: reservation.totalAmount,
				depositAmount: reservation.depositAmount ?? reservation.totalAmount,
				isComp: reservation.isComp,
				balanceSettledAmount: reservation.balanceSettledAmount,
				giftCardPaidAtDoor: reservation.giftCardPaidAtDoor
			},
			extras,
			after
		)
	);
	const extrasTotal = $derived(
		reservation.isComp ? 0 : after.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
	);

	const send: SubmitFunction = ({ cancel }) => {
		if (invalid || !changed) return cancel();
		extrasForm.submitting = true;
		extrasForm.error = null;
		return async ({ result, update }) => {
			const answer = 'data' in result ? (result.data as { message?: string; error?: string } | undefined) : undefined;
			const failure =
				requestFailure(result) ??
				(result.type === 'failure' ? (answer?.error ?? 'Les suppléments n’ont pas pu être modifiés.') : null);
			if (!failure) {
				// The fields are not to be emptied by the browser: they follow what is stored.
				await update({ reset: false });
				forgetExtras();
				if (result.type === 'success') toast.success('Succès', answer?.message ?? '');
				return;
			}
			// The figures are read again: they may be why. What was typed stays.
			if (result.type === 'failure') await refreshAll();
			extrasForm.submitting = false;
			if (open) Object.assign(extrasForm, { reservationId: reservation.id, error: failure });
			else toast.warning('Suppléments', failure, 10_000);
		};
	};

	onDestroy(forgetExtras);
</script>

{#snippet about(line: ReservationExtraChoice)}
	{#if !reservation.isComp}
		<span class="block">{money(line.unitPrice)} / {line.unit === 'per_person' ? 'pers.' : 'unité'}</span>
	{/if}
	{#if !line.onSale}
		<span class="block">Plus en vente</span>
	{:else if line.remaining !== null}
		<span class="block">Stock restant : {line.remaining}</span>
	{/if}
{/snippet}

{#snippet row(label: string, cents: number)}
	<div class="flex flex-wrap items-center justify-between gap-x-3">
		<span class="text-foreground-alt">{label}</span>
		<span class="ml-auto font-semibold text-foreground">{money(cents)}</span>
	</div>
{/snippet}

{#if open}
	<form method="POST" action="?/changeExtras" class="rounded-lg border border-border-card bg-background p-4" use:enhance={send}>
		<!-- min-w-0: a fieldset is never narrower than its content, and the column can be. -->
		<fieldset disabled={extrasForm.submitting} class="min-w-0 space-y-3 text-sm">
			<h3 class="font-semibold text-foreground">Suppléments</h3>
			{#if reservation.isComp}
				<p class="text-foreground-alt">Invitation : rien à payer.</p>
			{/if}
			{#each lines as line (line.extraId)}
				<div>
					<label for="{uid}-{line.extraId}" class="block break-words text-foreground">{line.nameFr}</label>
					<div class="flex flex-wrap items-center justify-between gap-2">
						<p id="{uid}-{line.extraId}-about" class="text-xs text-foreground-alt tabular-nums">{@render about(line)}</p>
						<input
							id="{uid}-{line.extraId}"
							type="number"
							inputmode="numeric"
							name="extra_{line.extraId}"
							min="0"
							step="1"
							aria-describedby="{uid}-{line.extraId}-about"
							aria-invalid={!line.valid}
							bind:value={() => line.typed, (quantity) => typeExtra(reservation.id, line.extraId, quantity)}
							class="ml-auto min-h-11 w-20 rounded-lg border border-border-input bg-background px-2 py-1.5 text-sm text-foreground tabular-nums"
						/>
						<input type="hidden" name="shown_{line.extraId}" value={line.quantity} />
					</div>
				</div>
			{/each}
			<input type="hidden" name="expected_total" value={quote.total} />
			<input type="hidden" name="expected_collect" value={quote.onSite.toCollect} />
			<input type="hidden" name="expected_gift" value={quote.onSite.giftCardCredit} />
			<input type="hidden" name="expected_back" value={quote.onSite.toGiveBack} />

			<div class="border-t border-border-card pt-2 tabular-nums">
				{@render row('Total suppléments', extrasTotal)}
			</div>
			<!-- Its place is kept, so that the button stays where it is while a quantity is typed. -->
			<div
				class="space-y-1 tabular-nums {quote.onSite.alreadyPaid > 0 ? 'min-h-23' : 'min-h-11'} {changed && !invalid
					? ''
					: 'invisible'}"
				aria-live="polite"
			>
				{@render row('Nouveau total', quote.total)}
				{#each balanceRevisionLinesFr(quote.onSite) as [label, cents] (label)}
					{@render row(label, cents)}
				{/each}
			</div>

			<button
				type="submit"
				disabled={!changed || invalid}
				class="min-h-11 w-full rounded-lg bg-foreground px-3 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:opacity-50"
			>
				Modifier les suppléments
			</button>
			<p class="min-h-15 leading-5 font-medium text-red-700 dark:text-red-300" role="alert">
				{invalid ? `Quantité de 0 à ${max}.` : extrasForm.reservationId === reservation.id ? (extrasForm.error ?? '') : ''}
			</p>
		</fieldset>
	</form>
{:else if extras.some((extra) => extra.quantity > 0)}
	<div class="space-y-2 rounded-lg border border-border-card bg-background p-4 text-sm">
		<h3 class="font-semibold text-foreground">Suppléments</h3>
		{#each extras.filter((extra) => extra.quantity > 0) as extra (extra.extraId)}
			<p class="break-words text-foreground">
				{extra.nameFr} × {extra.quantity}
				<span class="block text-xs text-foreground-alt tabular-nums">{money(extra.unitPrice * extra.quantity)}</span>
			</p>
		{/each}
	</div>
{/if}

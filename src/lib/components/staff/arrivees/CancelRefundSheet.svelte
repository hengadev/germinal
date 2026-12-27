<script lang="ts">
	/**
	 * La feuille Annuler / Rembourser d'une partie (issue 041), ouverte
	 * depuis le menu ⋮ de sa carte dans Arrivées. Annulation : le montant
	 * pré-rempli par la politique d'annulation, modifiable (0 autorisé), ou
	 * « Annulée par Germinal » pour un remboursement intégral. Remboursement
	 * sans annuler : le montant est à choisir, et la réservation reste telle
	 * quelle. Le serveur revérifie la permission et le jour en cours ; après
	 * un succès, un toast montre le message et la liste se recharge (une
	 * partie annulée quitte la liste).
	 */
	import { enhance, type SubmitFunction } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { fade, fly } from 'svelte/transition';
	import { Ban, LoaderCircle, X } from '@lucide/svelte';
	import { motion, cubicOut } from '#lib/components/staff/motion.ts';
	import AmountField from '#lib/components/AmountField.svelte';
	import GiftCardOwed from '#lib/components/GiftCardOwed.svelte';
	import OnSiteMoney from '#lib/components/OnSiteMoney.svelte';
	import KeptSentence from '#lib/components/KeptSentence.svelte';
	import type { DepositHeld } from '#lib/utils/deposit-refund.ts';
	import {
		CANCELLATION_NOTICES_FR,
		cancellationNoticeFr,
		refundNoticeFr,
		refundNoticesFr
	} from '#lib/utils/guest-notice.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import SheetMessage from '#lib/components/staff/SheetMessage.svelte';
	import { requestFailure } from '#lib/staff/offline/request-failure.ts';
	import { cancelRefundForm, closeCancelRefund } from './cancel-refund.svelte';
	import { HERE } from './party-answer.ts';
	import { holdTab } from '#lib/actions/hold-tab.ts';

	const toast = getToastContext();

	// The page renders twice (mobile and desktop): ids unique per copy.
	const uid = $props.id();

	const target = $derived(cancelRefundForm.target);
	const isCancel = $derived(cancelRefundForm.kind === 'cancel');
	const title = $derived(isCancel ? 'Annuler la réservation' : 'Rembourser sans annuler');

	const refundableLabel = $derived(
		target ? formatCurrency(target.refundable, target.currency, 'fr-FR') : ''
	);

	let sheetEl = $state<HTMLElement | null>(null);
	let submitting = $state(false);
	/** Why the last try did nothing: refused, or without an answer. */
	let error = $state<string | null>(null);
	// « Annulée par le client » (montant modifiable) ou « Annulée par Germinal ».
	let cancelledBy = $state<'guest' | 'germinal'>('guest');
	/** In euros; null when the field is empty, NaN when it holds no amount. */
	let amount = $state<number | null>(null);

	/** Des centimes, comme le champ les tient. */
	const typed = (cents: number) => cents / 100;

	$effect(() => {
		if (cancelRefundForm.kind) {
			error = null;
			cancelledBy = 'guest';
			// Annulation : ce que la politique suggère. Remboursement : rien, il se choisit.
			amount = cancelRefundForm.kind === 'cancel' ? typed(cancelRefundForm.target?.suggested ?? 0) : null;
			sheetEl?.focus();
		}
	});

	function close() {
		closeCancelRefund();
	}

	/** What the server answers to both forms. */
	interface Answer {
		message: string;
		/** Done, but money is still owed. */
		unfinished?: boolean;
		error: string;
		/** Où retournerait ce qui peut encore l'être. */
		depositHeld?: DepositHeld;
		/** What can still be given back, when it is no longer what the sheet shows. */
		refundable?: number;
		/** What is still owed, when only a part of the amount was given back. */
		missing?: number;
	}

	const send: SubmitFunction = () => {
		const name = target?.guestName ?? 'Réservation';
		submitting = true;
		error = null;
		return async ({ result, update }) => {
			const answer = 'data' in result ? (result.data as unknown as Answer) : null;
			error = requestFailure(result) ?? answer?.error ?? null;
			if (!error) await update(HERE);
			submitting = false;
			if (result.type === 'success' && answer) {
				// It asks for something: longer on screen than a simple success.
				if (answer.unfinished) toast.warning(name, answer.message, 10_000);
				else toast.success(name, answer.message);
				close();
			} else if (answer?.refundable !== undefined && cancelRefundForm.target) {
				// Rien ne repart sans un nouveau choix : ce qui manque encore, ou rien.
				cancelRefundForm.target.refundable = answer.refundable;
				cancelRefundForm.target.depositHeld = answer.depositHeld;
				amount = answer.missing ? typed(answer.missing) : null;
				await refreshAll();
			}
		};
	};

	const BTN =
		'inline-flex min-h-11 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
	const INPUT =
		'min-h-11 w-full rounded-md border border-border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none';
	// The sheet is as wide as the phone: what is said under an amount holds in one line.
	const ONE_LINE = 'min-h-5 w-0 min-w-full pt-1 text-xs leading-4';
	const LABEL = 'block text-sm font-medium text-foreground';
	const CHOICE =
		'flex min-h-11 w-full cursor-default items-center gap-2.5 rounded-md border px-3 text-sm font-medium outline-none select-none';
</script>

{#if cancelRefundForm.kind && target}
	<div
		class="fixed inset-0 z-[59] bg-black/50"
		transition:fade={{ duration: motion(150) }}
		onclick={close}
		aria-hidden="true"
		data-no-swipe
	></div>
	<div
		bind:this={sheetEl}
		{@attach holdTab}
		role="dialog"
		aria-modal="true"
		aria-label={title}
		tabindex="-1"
		class="fixed inset-x-0 bottom-0 z-[60] mx-auto max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border-t border-border-card bg-background p-4 [@media(display-mode:standalone)]:pb-8 shadow-lg"
		transition:fly={{ y: 320, duration: motion(250), easing: cubicOut }}
		onkeydown={(event) => event.key === 'Escape' && close()}
		data-no-swipe
	>
		<header class="mb-3 flex items-center justify-between gap-3">
			<h2 class="text-lg font-semibold text-foreground">{title}</h2>
			<button
				type="button"
				onclick={close}
				aria-label="Fermer"
				class="min-h-11 min-w-11 rounded-full text-foreground hover:bg-muted"
			>
				<X size={20} aria-hidden="true" />
			</button>
		</header>

		<p class="mb-3 text-sm text-muted-foreground">
			{target.guestName ?? '—'} · {target.quantity ?? '—'}
			{target.quantity === 1 ? 'personne' : 'personnes'} · {target.seatingLabel}
		</p>

		{#if isCancel}
			<form method="POST" action="?/cancelReservation" use:enhance={send}>
				<fieldset class="space-y-3" disabled={submitting}>
					<input type="hidden" name="reservationId" value={target.reservationId} />
					<input type="hidden" name="cancelledBy" value={cancelledBy} />
					<p class="text-sm text-foreground tabular-nums">
						Payé en ligne : {formatCurrency(target.paidOnline, target.currency, 'fr-FR')}
					</p>
					<OnSiteMoney collected={target.collectedOnSite} door={target.doorCredit} currency={target.currency} />

					<div class="space-y-2">
						<label class="{CHOICE} {cancelledBy === 'guest' ? 'border-foreground bg-muted/40' : 'border-border-card'}">
							<input
								type="radio"
								name="cancelledByChoice"
								value="guest"
								bind:group={cancelledBy}
								class="size-4 accent-foreground"
							/>
							<span>Annulée par le client</span>
						</label>
						<label class="{CHOICE} {cancelledBy === 'germinal' ? 'border-foreground bg-muted/40' : 'border-border-card'}">
							<input
								type="radio"
								name="cancelledByChoice"
								value="germinal"
								bind:group={cancelledBy}
								class="size-4 accent-foreground"
							/>
							<span>Annulée par Germinal — remboursement intégral&nbsp;: {refundableLabel}</span>
						</label>
					</div>

					{#if cancelledBy === 'guest'}
						<div>
							<label class={LABEL} for="{uid}-amount">Montant remboursé</label>
							<AmountField
								id="{uid}-amount"
								name="amount"
								bind:value={amount}
								required
								hint={target.suggested === null
									? ''
									: `selon la politique\u00a0: ${formatCurrency(target.suggested, target.currency, 'fr-FR')}`}
								messageClass={ONE_LINE}
								class="{INPUT} mt-1 tabular-nums"
							/>
						</div>
					{/if}
					<GiftCardOwed
						held={target.depositHeld}
						amount={cancelledBy === 'germinal' ? target.refundable / 100 : amount}
						currency={target.currency}
					/>

					<SheetMessage message={error}>
						<KeptSentence text={cancellationNoticeFr(target.guestReach)} wordings={CANCELLATION_NOTICES_FR} />
					</SheetMessage>

					<button
						type="submit"
						disabled={submitting}
						class="{BTN} w-full border-red-600 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
					>
						{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />
						{:else}<Ban size={16} aria-hidden="true" />{/if}
						Annuler la réservation
					</button>
				</fieldset>
			</form>
		{:else}
			<form method="POST" action="?/refundReservation" use:enhance={send}>
				<fieldset class="space-y-3" disabled={submitting}>
					<input type="hidden" name="reservationId" value={target.reservationId} />
					<!-- Ce que la personne a sous les yeux : renvoyé deux fois, l'argent ne part qu'une fois. -->
					<input type="hidden" name="refundableShown" value={target.refundable} />
					<dl class="space-y-1 text-sm">
						{#each [['Payé en ligne', target.paidOnline], ['Déjà remboursé', target.paidOnline - target.refundable]] as const as [what, cents] (what)}
							<div class="flex items-center justify-between">
								<dt class="text-foreground-alt">{what}</dt>
								<dd class="font-semibold text-foreground tabular-nums">
									{formatCurrency(cents, target.currency, 'fr-FR')}
								</dd>
							</div>
						{/each}
					</dl>
					<div>
						<label class={LABEL} for="{uid}-refund-amount">Montant à rembourser</label>
						<AmountField
							id="{uid}-refund-amount"
							name="amount"
							min={0.01}
							max={target.refundable / 100}
							currency={target.currency}
							bind:value={amount}
							required
							hint={`maximum\u00a0: ${refundableLabel}`}
							messageClass={ONE_LINE}
							class="{INPUT} mt-1 tabular-nums"
						/>
					</div>
					<GiftCardOwed held={target.depositHeld} {amount} currency={target.currency} />

					<SheetMessage message={error}>
						<KeptSentence
							text={refundNoticeFr(target.guestReach, { stays: true, held: target.depositHeld })}
							wordings={refundNoticesFr(true)}
						/>
					</SheetMessage>

					<button
						type="submit"
						disabled={submitting}
						class="{BTN} w-full border-foreground bg-foreground text-background hover:bg-foreground/90 disabled:opacity-50"
					>
						{#if submitting}<LoaderCircle size={16} class="animate-spin" aria-hidden="true" />{/if}
						Rembourser {amount !== null && Number.isFinite(amount) ? formatCurrency(Math.round(amount * 100), target.currency, 'fr-FR') : ''}
					</button>
				</fieldset>
			</form>
		{/if}
	</div>
{/if}

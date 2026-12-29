<script lang="ts">
	/**
	 * Every refund of the admin that cancels nothing: what a Reservation is
	 * owed and why, then a panel that gives it back. Nothing leaves before its
	 * second button. What it sends is made not to leave twice
	 * (refundWithoutCancelling).
	 */
	import { onDestroy } from 'svelte';
	import { enhance } from '$app/forms';
	import { refreshAll } from '$app/navigation';
	import { RotateCcw } from '@lucide/svelte';
	import AmountField from '#lib/components/AmountField.svelte';
	import GiftCardOwed from '#lib/components/GiftCardOwed.svelte';
	import KeptSentence from '#lib/components/KeptSentence.svelte';
	import { refundNoticeFr, refundNoticesFr, type GuestReach } from '#lib/utils/guest-notice.ts';
	import { getToastContext } from '#lib/components/toast/state.svelte.ts';
	import { again, sending } from '#lib/utils/sending.svelte.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { heldTotal, refundSharesFr, type DepositHeld } from '#lib/utils/deposit-refund.ts';
	import SendButton from './SendButton.svelte';
	import SignIn from './SignIn.svelte';
	import { closeRefundPanel, forgetRefund, openRefundPanel, refundPanel } from './refund-panel.svelte.ts';

	let {
		reservation,
		held,
		owed,
		guestReach,
		heading = 'h3',
		onGivenBack
	}: {
		reservation: { id: string; status: string; currency: string };
		/** How the Guest would be told. */
		guestReach: GuestReach;
		/** What can still be given back, and where it goes. */
		held: DepositHeld;
		/** What À traiter says that is owed; null when nothing is. */
		owed: {
			kind: string;
			amount: number;
			detail: string;
			stripeSays: string | null;
			guestWasTold: boolean;
			unanswered: boolean;
		} | null;
		/** Under the title of the page, it is a block of its own; among the actions, a part of one. */
		heading?: 'h2' | 'h3';
		/** « C’est rendu », for a refused refund that can be closed by hand. */
		onGivenBack?: () => void;
	} = $props();

	const toast = getToastContext();
	// The page of a Reservation can have the panel at two places.
	const uid = $props.id();

	const money = (cents: number) => formatCurrency(cents, reservation.currency, 'fr-FR');
	const refundable = $derived(heldTotal(held));
	// The Deposit of a cancelled Reservation can be given back as a gesture; any
	// other one keeps it, unless something is owed.
	const offered = $derived(refundable > 0 && (owed !== null || reservation.status === 'cancelled'));
	const isOpen = $derived(
		refundPanel.isOpen && refundPanel.reservationId === reservation.id && refundPanel.status === reservation.status
	);
	const alert = $derived(owed && (!isOpen || refundPanel.hadAlert) ? owed : null);
	const problem = $derived.by(() => {
		if (!alert) return '';
		const amount = money(alert.amount);
		if (alert.kind === 'paid_without_seat') return `Payé sans place : ${amount} à rendre. ${alert.detail}.`;
		if (alert.unanswered) {
			return `Remboursement de ${amount} sans réponse de Stripe : l’argent est peut-être parti. Redemandez le même montant, il ne partira pas deux fois.`;
		}
		return `Remboursement de ${amount} refusé par Stripe : ${alert.stripeSays ? 'voir le détail.' : alert.detail}`;
	});

	const cents = $derived(Math.round((refundPanel.amount || 0) * 100));
	const stays = $derived(reservation.status === 'confirmed');
	const consequence = $derived(refundNoticeFr(guestReach, { stays, held }));

	const open = () =>
		openRefundPanel({ reservationId: reservation.id, status: reservation.status, refundable, owed: owed?.amount ?? null });

	const refund = sending({
		says: again('Réessayez avec le même montant : il ne partira pas deux fois.'),
		refusal: 'Le remboursement n’a pas abouti.',
		before: () => {
			refundPanel.submitting = true;
			refundPanel.problem = null;
		},
		after: ({ message }) => {
			forgetRefund();
			toast.success('Remboursement', message ?? '');
		},
		failed: async (problem, answer) => {
			if (answer) await refreshAll();
			if (answer?.refundable !== undefined) {
				// Nothing leaves again without a new choice: what is still owed, or nothing.
				const rest = answer.missing ?? owed?.amount ?? null;
				refundPanel.refundable = answer.refundable;
				refundPanel.amount = rest === null ? null : Math.min(rest, answer.refundable) / 100;
			}
			if (offered && isOpen) {
				refundPanel.problem = problem;
			} else {
				// The panel goes away with what it was about: said elsewhere.
				forgetRefund();
				toast.warning('Remboursement', problem.text, 10_000);
			}
			return true;
		},
		settled: () => {
			refundPanel.submitting = false;
		}
	});

	onDestroy(closeRefundPanel);

	const BTN =
		'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-foreground focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50';
</script>

{#if alert}
	<div class="text-sm text-red-700 dark:text-red-300">
		<p class="font-medium">{problem}</p>
		{#if alert.guestWasTold}
			<p class="mt-1">Stripe l’avait d’abord accepté : le client a été prévenu d’un remboursement qui n’est pas venu.</p>
		{/if}
		{#if alert.stripeSays}
			<details class="text-foreground-alt">
				<summary class="flex min-h-11 w-fit cursor-pointer items-center underline underline-offset-2 lg:min-h-8">Détail</summary>
				<p class="break-words" lang="en">{alert.stripeSays}</p>
			</details>
		{/if}
	</div>
{/if}

{#if offered && !isOpen}
	<button
		type="button"
		onclick={open}
		class="{BTN} w-full border border-border-input text-foreground hover:bg-muted"
	>
		<RotateCcw size={18} aria-hidden="true" />
		Traiter le remboursement
	</button>
{:else if offered}
	<form method="POST" action="?/refund" class="rounded-lg border border-border-input p-4" use:enhance={refund.enhance}>
		<!-- min-w-0: a fieldset is never narrower than its content, and the column can be. -->
		<fieldset disabled={refundPanel.submitting} class="min-w-0 space-y-2">
			<input type="hidden" name="refundableShown" value={refundPanel.refundable} />
			<input type="hidden" name="statusShown" value={refundPanel.status} />
			<svelte:element this={heading} class="text-sm font-semibold text-foreground">Traiter le remboursement</svelte:element>
			<div>
				<label for="{uid}-amount" class="mb-1 block text-sm text-foreground-alt">Montant à rembourser</label>
				<AmountField
					id="{uid}-amount"
					name="amount"
					min={0.01}
					max={refundPanel.refundable / 100}
					currency={reservation.currency}
					bind:value={refundPanel.amount}
					required
					hint={`maximum\u00a0: ${money(refundPanel.refundable)}`}
					class="min-h-11 w-full rounded-lg border border-border-input bg-background px-3 py-2 text-sm text-foreground tabular-nums"
				/>
			</div>
			{#if held.giftCard > 0}
				<!-- Its place is kept while the amount changes. -->
				<p class="min-h-8 text-xs leading-4 text-foreground-alt tabular-nums">{refundSharesFr(held, cents, reservation.currency)}</p>
			{/if}
			<GiftCardOwed {held} amount={refundPanel.amount} currency={reservation.currency} />

			<!-- A refusal takes the place of what the button does: nothing moves. -->
			<p class="min-h-20 text-sm leading-5 {refundPanel.problem ? 'font-medium text-red-700 dark:text-red-300' : 'text-foreground-alt'}" aria-live="polite">
				<KeptSentence text={refundPanel.problem?.text ?? consequence} wordings={refundNoticesFr(stays)} />
				{#if refundPanel.problem?.signIn}<SignIn />{/if}
			</p>

			<div class="flex flex-wrap gap-2">
				<button type="button" onclick={closeRefundPanel} class="{BTN} border border-border-input text-foreground-alt hover:bg-muted">
					Retour
				</button>
				<SendButton busy={refundPanel.submitting} doing="Envoi…" class="{BTN} flex-1 bg-foreground text-background hover:opacity-90">
					Rembourser {cents > 0 ? money(cents) : ''}
				</SendButton>
			</div>
		</fieldset>
	</form>
{/if}

{#if alert && onGivenBack && !(offered && isOpen)}
	<button type="button" onclick={onGivenBack} class="{BTN} w-full border border-border-input text-foreground hover:bg-muted">
		C’est rendu
	</button>
{/if}

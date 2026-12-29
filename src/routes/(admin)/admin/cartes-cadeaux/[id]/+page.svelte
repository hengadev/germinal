<script lang="ts">
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import { dateTime, PARIS, shortDate } from '#lib/utils/french-dates.ts';
	import { enhance } from '$app/forms';
	import { CalendarClock, Ban } from '@lucide/svelte';
	import Modal from '#lib/components/ui/Modal.svelte';
	import SendButton from '#lib/components/admin/SendButton.svelte';
	import SendProblem from '#lib/components/admin/SendProblem.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { sending } from '#lib/utils/sending.svelte.ts';
	import type { ActionData, PageData } from './$types';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { formatGiftCardCode } from '#lib/utils/gift-card.ts';

	let { data, form }: { data: PageData; form: ActionData } = $props();
	const uid = $props.id();

	const card = $derived(data.card);

	const formatDate = (value: string | Date) => shortDate(new Date(value), PARIS);

	const formatDateTime = (value: string | Date) => dateTime(new Date(value), PARIS);

	const reasonLabels: Record<string, string> = {
		booking: 'Réservation',
		door: 'Paiement à la porte',
		refund: 'Remboursement',
		admin_adjustment: 'Ajustement admin'
	};

	const signedAmount = (cents: number) => `${cents < 0 ? '−' : '+'}${formatCurrency(Math.abs(cents), 'EUR', 'fr-FR')}`;

	const statusLabel = $derived(
		card.status === 'cancelled'
			? 'Annulée'
			: new Date(card.expiresAt).getTime() <= Date.now()
				? 'Expirée'
				: card.balance <= 0
					? 'Épuisée'
					: 'Active'
	);

	// « Prolonger » : one more year after the current expiry (or after
	// today, for a card already expired), prefilled and editable.
	const defaultExpiry = $derived.by(() => {
		const from = Math.max(new Date(card.expiresAt).getTime(), Date.now());
		const next = new Date(from);
		next.setFullYear(next.getFullYear() + 1);
		return next.toISOString().slice(0, 10);
	});
	let extendValue = $state('');
	$effect.pre(() => {
		extendValue = defaultExpiry;
	});

	const extend = sending({ says: 'button', reason: (answer) => answer.extendError, reset: false });

	let cancelModalOpen = $state(false);
	const cancel = sending({ says: 'button', reason: (answer) => answer.cancelError });
</script>

<svelte:head>
	<title>Carte {formatGiftCardCode(card.code)} — Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<BackLink href="/admin/cartes-cadeaux" />
	<div class="mb-6">
		<h1 class="text-2xl font-semibold text-foreground font-mono">{formatGiftCardCode(card.code)}</h1>
		<p class="text-sm text-muted-foreground mt-1">
			{statusLabel} — émise le {formatDate(card.createdAt)}
			{#if card.origin === 'admin'}à la main{:else}en ligne{/if}
		</p>
	</div>

	<div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
		<!-- Card details -->
		<div class="bg-background rounded-lg border border-border-card p-6">
			<dl class="space-y-4">
				<div>
					<dt class="text-sm text-muted-foreground">Montant initial</dt>
					<dd class="text-foreground font-medium">{formatCurrency(card.initialAmount, 'EUR', 'fr-FR')}</dd>
				</div>
				<div>
					<dt class="text-sm text-muted-foreground">Solde</dt>
					<dd class="text-foreground font-medium">{formatCurrency(card.balance, 'EUR', 'fr-FR')}</dd>
				</div>
				<div>
					<dt class="text-sm text-muted-foreground">Expiration</dt>
					<dd class="text-foreground font-medium">{formatDate(card.expiresAt)}</dd>
				</div>
				<div>
					<dt class="text-sm text-muted-foreground">Destinataire</dt>
					<dd class="text-foreground font-medium">
						{card.recipientName ?? '—'}
						{#if card.recipientEmail}<p class="text-sm text-muted-foreground">{card.recipientEmail}</p>{/if}
					</dd>
				</div>
				{#if card.buyerName || card.buyerEmail}
					<div>
						<dt class="text-sm text-muted-foreground">Acheteur</dt>
						<dd class="text-foreground font-medium">
							{card.buyerName ?? '—'}
							{#if card.buyerEmail}<p class="text-sm text-muted-foreground">{card.buyerEmail}</p>{/if}
						</dd>
					</div>
				{/if}
				{#if card.stripeReference}
					<div>
						<dt class="text-sm text-muted-foreground">Référence Stripe</dt>
						<dd class="text-foreground font-medium">{card.stripeReference}</dd>
					</div>
				{/if}
				{#if card.message}
					<div>
						<dt class="text-sm text-muted-foreground">Message</dt>
						<dd class="text-foreground whitespace-pre-wrap">{card.message}</dd>
					</div>
				{/if}
			</dl>

			{#if card.status === 'active'}
				<div class="mt-6 flex flex-col gap-3">
					<form
						action="?/extend"
						method="post"
						use:enhance={extend.enhance}
						class="flex flex-col gap-2"
					>
						<input
							id="{uid}-extend"
							name="expiresAt"
							type="date"
							bind:value={extendValue}
							class="w-full px-4 py-2.5 border border-border-input rounded-lg text-sm bg-background text-foreground"
							aria-label="Nouvelle date d'expiration"
						/>
						<SendButton busy={extend.busy} doing="Enregistrement…" class="px-4 py-2.5 rounded-lg text-sm font-medium bg-foreground text-background hover:opacity-90">
							<CalendarClock size={16} /> Prolonger
						</SendButton>
					</form>
					<!-- As high as a sentence on two lines: « Annuler » below does not move. -->
					<div class="min-h-10">
						{#if form?.extendSuccess && !extend.busy && !extend.problem}
							<p role="status" class="text-sm text-muted-foreground">Carte prolongée.</p>
						{/if}
						<SendProblem problem={extend.problem} place="" />
					</div>

					<button
						type="button"
						class="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium border border-border-input text-foreground hover:bg-muted"
						onclick={() => {
							cancel.clear();
							cancelModalOpen = true;
						}}
					>
						<Ban size={16} /> Annuler
					</button>
					<Modal bind:isOpen={cancelModalOpen} title="Annuler la carte">
						<p class="text-sm text-foreground mb-4">
							La carte ne pourra plus être utilisée ; son relevé est conservé. Le code n'apparaît
							jamais en entier dans le journal d'audit (quatre derniers caractères seulement).
						</p>
						<form action="?/cancel" method="post" use:enhance={cancel.enhance}>
							<input type="hidden" name="confirm" value="1" />
							<div class="flex justify-end gap-2">
								<button type="button" class="px-4 py-2 rounded-lg text-sm border border-border-input text-foreground hover:bg-muted" onclick={() => (cancelModalOpen = false)}>Retour</button>
								<SendButton busy={cancel.busy} doing="Enregistrement…" class="px-4 py-2 rounded-lg text-sm font-medium bg-foreground text-background hover:opacity-90">Annuler la carte</SendButton>
							</div>
							<SendProblem problem={cancel.problem} />
						</form>
					</Modal>
				</div>
			{/if}
		</div>

		<!-- Ledger -->
		<div class="lg:col-span-2 bg-background rounded-lg border border-border-card overflow-hidden">
			<div class="px-6 py-4 border-b border-border-card">
				<h2 class="text-lg font-semibold text-foreground">Relevé</h2>
				<p class="text-sm text-muted-foreground">Le solde vaut toujours le montant initial plus le relevé.</p>
			</div>
			{#if data.ledger.length === 0}
				<p class="px-6 py-12 text-center text-muted-foreground">Aucun mouvement. Solde intact.</p>
			{:else}
				<SlidingBox label="Relevé" class="hidden lg:block">
					<table class="w-full">
						<thead class="bg-muted border-b border-border-card">
							<tr>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Date</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Motif</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Montant</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Réservation</th>
								<th class="px-2.5 xl:px-6 py-4 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Par</th>
							</tr>
						</thead>
						<tbody class="divide-y divide-border-card">
							{#each data.ledger as row (row.id)}
								<tr>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">{formatDateTime(row.createdAt)}</td>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">{reasonLabels[row.reason] ?? row.reason}</td>
									<td class="px-2.5 xl:px-6 py-4 font-medium {row.amount < 0 ? 'text-foreground' : 'text-foreground'}">
										{signedAmount(row.amount)}
									</td>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">
										{#if row.reservationId}
											<a href="/admin/reservations/{row.reservationId}" class="text-foreground hover:underline">Voir</a>
										{:else}—{/if}
									</td>
									<td class="px-2.5 xl:px-6 py-4 text-foreground">{row.actorName ?? '—'}</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</SlidingBox>
				<div class="space-y-3 p-3 lg:hidden">
					{#each data.ledger as row (row.id)}
						{#snippet booking()}
							{#if row.reservationId}
								<a href="/admin/reservations/{row.reservationId}" class="inline-flex min-h-11 min-w-11 items-center underline underline-offset-2">Voir</a>
							{:else}—{/if}
						{/snippet}
						<ValuesCard
							title={formatDateTime(row.createdAt)}
							level={3}
							values={[
								{ name: 'Montant', value: signedAmount(row.amount), large: true },
								{ name: 'Motif', value: reasonLabels[row.reason] ?? row.reason },
								{ name: 'Réservation', value: booking },
								{ name: 'Par', value: row.actorName }
							]}
						/>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</div>

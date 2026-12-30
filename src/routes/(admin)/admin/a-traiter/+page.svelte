<script lang="ts">
	import { dateTime } from '#lib/utils/french-dates.ts';
	import { AlertTriangle, CircleAlert } from '@lucide/svelte';
	import type { PageData } from './$types';
	import FailedEmails from './FailedEmails.svelte';
	import GivenOtherwise from '#lib/components/admin/GivenOtherwise.svelte';
	import RefusedClosed from '#lib/components/admin/RefusedClosed.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { formatCurrency } from '#lib/utils/currency.ts';

	let { data }: { data: PageData } = $props();

	type Alert = (typeof data.alerts)[number];

	// One group per kind, each with one sentence on what to do.
	const groups: { kind: Alert['kind']; title: string; whatToDo: string }[] = [
		{
			kind: 'refund_failed',
			title: 'Remboursements refusés',
			whatToDo:
				'Stripe n’a pas rendu cet argent (annulation, personnes en moins, ou remboursement abandonné après coup). Ouvrez la réservation et remboursez le montant dû à la main, ici ou dans Stripe. Si c’est réglé sans Stripe, ou s’il n’y a plus rien à rendre, appuyez sur « C’est rendu ».'
		},
		{
			kind: 'gift_card_lost',
			title: 'À rendre autrement que sur la carte cadeau',
			whatToDo:
				'La carte cadeau utilisée pour payer est annulée ou n’est plus valable : rien n’y est retourné, et le client n’a pas été prévenu de ce montant. Contactez-le, rendez-le par un autre moyen, puis appuyez sur « C’est rendu ».'
		},
		{
			kind: 'paid_without_seat',
			title: 'Payés sans place',
			whatToDo:
				'Une réservation expirée ou annulée garde un paiement non remboursé. Ouvrez la réservation et remboursez-le à la main.'
		},
		{
			kind: 'refunded_but_active',
			title: 'Remboursées mais toujours actives',
			whatToDo:
				"Le paiement a été remboursé (souvent à la main dans Stripe) mais la réservation reste confirmée : ses places restent prises. Ouvrez-la et annulez-la."
		},
		{
			kind: 'dispute_open',
			title: 'Litiges Stripe à répondre',
			whatToDo:
				"Un litige Stripe attend une réponse avant son échéance. Ouvrez-le dans Stripe et soumettez vos preuves."
		},
		{
			kind: 'balance_unsettled',
			title: 'Soldes non réglés',
			whatToDo:
				"Le service est passé et le solde n'est pas marqué réglé. Vérifiez le rapport du terminal, puis marquez le solde réglé ou contactez le client."
		}
	];

	// Told apart by their address: a Payment disputed twice gives two lines to one Reservation.
	const alertsOf = (kind: Alert['kind']) => data.alerts.filter((alert) => alert.kind === kind);
	const knownKinds = new Set(groups.map((g) => g.kind));

	const BUTTON =
		'inline-flex min-h-11 items-center px-3 bg-background border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors text-sm font-medium whitespace-nowrap';
</script>

{#snippet afterDetail(alert: Alert)}
	{#if alert.guestWasTold}
		<p class="mt-1">Stripe l’avait d’abord accepté : le client a été prévenu d’un remboursement qui n’est pas venu.</p>
	{/if}
	{#if alert.stripeSays}
		<details class="text-foreground-alt">
			<summary class="flex min-h-11 w-fit cursor-pointer items-center underline underline-offset-2 lg:min-h-8">Détail</summary>
			<p class="break-words" lang="en">{alert.stripeSays}</p>
		</details>
	{/if}
{/snippet}

{#snippet buttons(alert: Alert)}
	{#if alert.kind === 'dispute_open'}
		<a href={alert.href} target="_blank" rel="noopener" class={BUTTON}>Répondre dans Stripe ↗</a>
		<a href="/admin/reservations/{alert.reservationId}" class={BUTTON}>Voir la réservation</a>
	{:else}
		{#if alert.owedUpTo}
			<GivenOtherwise
				reservationId={alert.reservationId}
				guestName={alert.guestName}
				amount={alert.amount}
				upTo={alert.owedUpTo}
				currency={alert.currency}
			/>
		{/if}
		{#if alert.refusedUpTo}
			<RefusedClosed
				reservationId={alert.reservationId}
				guestName={alert.guestName}
				amount={alert.amount}
				upTo={alert.refusedUpTo}
				currency={alert.currency}
			/>
		{/if}
		<a href={alert.href} class={BUTTON}>Ouvrir</a>
	{/if}
{/snippet}

<svelte:head>
	<title>À traiter · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<div class="mb-8">
		<h1 class="text-2xl font-semibold text-foreground mb-1">À traiter : argent et emails</h1>
		<p class="text-muted-foreground">Les réservations dont l’argent attend une décision, et les emails qui ne sont pas partis</p>
	</div>

	{#if data.alerts.length === 0 && data.emails.length === 0}
		<div class="bg-background rounded-lg border border-border-card p-8 text-center">
			<p class="text-muted-foreground">Rien à traiter.</p>
		</div>
	{:else}
		{#each groups as group (group.kind)}
			{@const alerts = alertsOf(group.kind)}
			{#if alerts.length > 0}
				<section class="mb-8">
					<div class="mb-3">
						<h2 class="text-lg font-semibold text-foreground flex items-center gap-2">
							{#if group.kind === 'refund_failed' || group.kind === 'gift_card_lost' || group.kind === 'dispute_open'}
								<AlertTriangle size={17} class="shrink-0 text-red-700 dark:text-red-300" />
							{:else}
								<CircleAlert size={17} class="shrink-0 text-amber-700 dark:text-amber-300" />
							{/if}
							{group.title}
							<span class="text-sm font-normal text-muted-foreground">({alerts.length})</span>
						</h2>
						<p class="text-sm text-muted-foreground">{group.whatToDo}</p>
					</div>
					<SlidingBox label={group.title} class="bg-background rounded-lg border border-border-card hidden xl:block">
						<table class="w-full text-sm">
							<thead>
								<tr class="border-b border-border-card text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
									<th class="px-4 py-3">Montant</th>
									<th class="px-4 py-3">Client</th>
									<th class="px-4 py-3">Événement</th>
									<th class="px-4 py-3">Séance</th>
									<th class="px-4 py-3">Détail</th>
									<th class="px-4 py-3"><span class="sr-only">Action</span></th>
								</tr>
							</thead>
							<tbody>
								{#each alerts as alert (alert.href)}
									<tr class="border-b border-border-card last:border-b-0 {alert.kind === 'refund_failed' ? 'text-red-700 dark:text-red-300' : ''}">
										<td class="px-4 py-3 font-semibold whitespace-nowrap">
											{formatCurrency(alert.amount, alert.currency, 'fr-FR')}
										</td>
										<td class="px-4 py-3">{alert.guestName}</td>
										<td class="px-4 py-3 min-w-40">{alert.eventTitle}</td>
										<td class="px-4 py-3 whitespace-nowrap">{dateTime(alert.seatingStart, alert.timeZone)}</td>
										<td class="px-4 py-3 min-w-52 max-w-md">
											{alert.detail}
											{@render afterDetail(alert)}
										</td>
										<td class="px-4 py-3 text-right">
											<!-- Those of a dispute are long: side by side, they leave no room for the name of the Event. -->
											<div class="flex justify-end gap-2 text-left {alert.kind === 'dispute_open' ? 'flex-wrap 2xl:flex-nowrap' : ''}">
												{@render buttons(alert)}
											</div>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</SlidingBox>
					<div class="space-y-3 xl:hidden">
						{#each alerts as alert (alert.href)}
							{@const red = alert.kind === 'refund_failed' ? 'text-red-700 dark:text-red-300' : ''}
							{#snippet amount()}
								<span class={red}>{formatCurrency(alert.amount, alert.currency, 'fr-FR')}</span>
							{/snippet}
							{#snippet detail()}
								<div class="font-normal {red}">
									{alert.detail}
									{@render afterDetail(alert)}
								</div>
							{/snippet}
							{#snippet actions()}
								{@render buttons(alert)}
							{/snippet}
							<ValuesCard
								title={alert.guestName || '—'}
								level={3}
								href={alert.kind === 'dispute_open' ? `/admin/reservations/${alert.reservationId}` : alert.href}
								values={[
									{ name: 'Montant', value: amount, large: true },
									{ name: 'Séance', value: dateTime(alert.seatingStart, alert.timeZone) },
									{ name: 'Événement', value: alert.eventTitle, wide: true },
									{ name: 'Détail', value: detail, wide: true }
								]}
								{actions}
							/>
						{/each}
					</div>
				</section>
			{/if}
		{/each}

		<!-- Safety net for kinds the page doesn't describe yet (later issues). -->
		{#each data.alerts.filter((alert) => !knownKinds.has(alert.kind)) as alert (alert.href)}
			<p class="text-sm text-foreground-alt">
				<a href={alert.href} class="underline">{alert.guestName}</a> — {alert.detail}
			</p>
		{/each}
	{/if}
	<!-- Outside the condition: a question that closes gives its answer after the last row has gone. -->
	<FailedEmails emails={data.emails} button={BUTTON} />
</div>

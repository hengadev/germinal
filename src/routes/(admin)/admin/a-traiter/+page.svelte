<script lang="ts">
	import { dateTime } from '#lib/utils/french-dates.ts';
	import { AlertTriangle, CircleAlert } from '@lucide/svelte';
	import type { PageData } from './$types';
	import FailedEmails from './FailedEmails.svelte';
	import GivenOtherwise from '#lib/components/admin/GivenOtherwise.svelte';
	import RefusedClosed from '#lib/components/admin/RefusedClosed.svelte';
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
		'inline-flex min-h-11 items-center rounded-full bg-muted px-4 text-sm font-medium whitespace-nowrap text-foreground transition-colors hover:bg-foreground/10';

	// A phone: who and the amount, the Seating, why, then the buttons, one under the other. A
	// computer: the amount first, then who over why, and the buttons; from 1280 px why has its
	// column. The last column has one width, so that the others line up from a line to the next.
	const LINE =
		'grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 border-b border-foreground/10 px-1 py-3 lg:grid-cols-[7.5rem_minmax(0,1fr)_13rem] xl:grid-cols-[7.5rem_minmax(0,1.2fr)_minmax(0,1fr)_22rem] lg:gap-x-5 lg:px-3';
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

<div class="px-4 sm:px-6 lg:px-8 py-3 lg:py-8">
	<div class="mb-5 lg:mb-8">
		<h1 class="text-2xl font-semibold text-foreground mb-1">À traiter : argent et emails</h1>
		<p class="text-muted-foreground max-lg:text-sm">Les réservations dont l’argent attend une décision, et les emails qui ne sont pas partis</p>
	</div>

	{#if data.alerts.length === 0 && data.emails.length === 0}
		<div class="rounded-[1.625rem] bg-muted p-8 text-center">
			<p class="text-muted-foreground">Rien à traiter.</p>
		</div>
	{:else}
		{#each groups as group (group.kind)}
			{@const alerts = alertsOf(group.kind)}
			{#if alerts.length > 0}
				<section class="mb-9">
					<div class="mb-3 px-1 lg:px-3">
						<h2 class="text-lg font-semibold text-foreground flex items-center gap-2">
							{#if group.kind === 'refund_failed' || group.kind === 'gift_card_lost' || group.kind === 'dispute_open'}
								<AlertTriangle size={17} class="shrink-0 text-red-700 dark:text-red-300" />
							{:else}
								<CircleAlert size={17} class="shrink-0 text-foreground" />
							{/if}
							{group.title}
							<span class="text-sm font-normal text-muted-foreground" style="font-family: var(--font-sans)">({alerts.length})</span>
						</h2>
						<p class="text-sm text-muted-foreground">{group.whatToDo}</p>
					</div>
					<!-- One line an alert, the same at every width: who and how much, for which Seating,
					     why, then what can be done. A refund that failed is in red. -->
					<ul aria-label={group.title} data-alerts class="border-t border-foreground/10">
						{#each alerts as alert (alert.href)}
							{@const red = alert.kind === 'refund_failed' ? 'text-red-700 dark:text-red-300' : ''}
							<li class={LINE}>
								<h3 class="min-w-0 text-[1.0625rem] leading-snug font-medium break-words text-foreground">
									<a
										href={alert.kind === 'dispute_open' ? `/admin/reservations/${alert.reservationId}` : alert.href}
										class="hover:underline"
									>{alert.guestName || '—'}</a>
								</h3>
								<p class="text-right text-[1.0625rem] leading-snug font-medium whitespace-nowrap tabular-nums {red || 'text-foreground'} lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:text-left">
									{formatCurrency(alert.amount, alert.currency, 'fr-FR')}
								</p>
								<p class="col-span-2 text-[0.9rem] leading-snug text-muted-foreground lg:col-span-1 lg:col-start-2">
									<span class="note">{alert.eventTitle}</span>
									<span class="note whitespace-nowrap">{dateTime(alert.seatingStart, alert.timeZone)}</span>
								</p>
								<div class="col-span-2 text-[0.9375rem] leading-snug {red || 'text-foreground'} pt-1 lg:col-span-1 lg:col-start-2 xl:col-start-3 xl:row-span-2 xl:row-start-1 xl:pt-0">
									{alert.detail}
									{@render afterDetail(alert)}
								</div>
								<!-- Those of a dispute are long: they wrap rather than push the reason away. -->
								<div class="col-span-2 flex flex-wrap gap-2 max-lg:pt-2 lg:col-span-1 lg:col-start-3 lg:row-span-3 lg:row-start-1 lg:justify-end xl:col-start-4 xl:row-span-2 xl:row-start-1">
									{@render buttons(alert)}
								</div>
							</li>
						{/each}
					</ul>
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

<style>
	/* A dot between the Event and its Seating. */
	.note:not(:last-child)::after {
		content: '·';
		margin-inline: 0.45em 0.2em;
		color: var(--muted-foreground);
	}
</style>

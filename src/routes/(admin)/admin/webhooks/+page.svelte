<script lang="ts">
	import { refreshAll } from '$app/navigation';
	import { CheckCircle2 } from '@lucide/svelte';
	import type { PageData } from './$types';
	import BackLink from '#lib/components/admin/BackLink.svelte';
	import Question from '#lib/components/admin/Question.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { dateTime, PARIS, wholeHours } from '#lib/utils/french-dates.ts';

	type Payment = PageData['payments'][number];

	let { data }: { data: PageData } = $props();

	const STATES: Record<string, { text: string; look: string }> = {
		succeeded: { text: 'Payé', look: 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300' },
		pending: { text: 'En attente', look: 'bg-yellow-50 text-yellow-800 dark:bg-yellow-950/40 dark:text-yellow-300' },
		failed: { text: 'Échoué', look: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300' },
		refunded: { text: 'Remboursé', look: 'bg-muted text-foreground-alt' }
	};
	const RESERVATION: Record<string, string> = { pending: 'En attente de paiement', confirmed: 'Confirmée', cancelled: 'Annulée', expired: 'Expirée' };

	/** What the app itself writes, in English, when nobody has paid in time. */
	const WHY: Record<string, string> = { 'Reservation expired': 'La réservation a expiré avant le paiement.' };
	const why = ({ lastError }: Payment) => lastError && (WHY[lastError] ?? lastError);

	const amount = (payment: Payment) => formatCurrency(payment.amount, payment.currency, 'fr-FR');
	const when = (payment: Payment) => dateTime(payment.createdAt, PARIS);

	let question = $state<Question>();

	/** What Stripe's answer does, for the Reservation as it is now. */
	const WHAT_FOLLOWS = {
		confirm: 'La réservation sera confirmée comme si Stripe venait de répondre.',
		refund: 'La réservation n’attend plus ce paiement : il sera remboursé en entier, et le client prévenu.',
		note: 'La réservation est déjà confirmée : le paiement sera noté comme reçu.'
	};

	const askRetry = (payment: Payment, from: EventTarget | null) =>
		payment.next &&
		question?.ask(
			{
				title: 'Traiter ce paiement de nouveau ?',
				text: [
					`${amount(payment)}${payment.reservation ? `, ${payment.reservation.guestName}` : ''}.`,
					WHAT_FOLLOWS[payment.next],
					'Si Stripe n’a pas reçu l’argent, rien ne change.'
				].join(' '),
				confirm: 'Traiter de nouveau',
				doing: 'Demande à Stripe…',
				says: 'once',
				plain: true,
				action: '?/retry',
				fields: { paymentId: payment.id, next: payment.next },
				// The row may no longer say what is true.
				failed: () => void refreshAll()
			},
			from
		);
</script>

<svelte:head>
	<title>Journal technique des paiements | Tableau de bord Admin</title>
</svelte:head>

{#snippet state(payment: Payment)}
	{@const { text, look } = STATES[payment.status] ?? { text: payment.status, look: 'bg-muted text-foreground-alt' }}
	<span class="inline-flex rounded-full px-2.5 py-1 text-xs font-medium {look}">{text}</span>
{/snippet}

{#snippet meal(payment: Payment)}
	{#if payment.reservation}
		<p class="text-foreground-alt">{payment.reservation.eventTitle} · {wholeHours(payment.reservation.sessionTitle)}</p>
		<p class="text-foreground-alt">Réservation : {RESERVATION[payment.reservation.status] ?? payment.reservation.status}</p>
	{/if}
{/snippet}

{#snippet retry(payment: Payment)}
	{#if payment.next}
		<button
			type="button"
			data-asks="retry-webhook"
			aria-label="Traiter de nouveau : {payment.stripePaymentIntentId}"
			onclick={(event) => askRetry(payment, event.currentTarget)}
			class="inline-flex min-h-11 items-center justify-center rounded-lg border border-border-input px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted lg:min-h-9 lg:whitespace-nowrap"
		>
			Traiter de nouveau
		</button>
	{:else}
		<p class="text-sm text-foreground-alt">Rien à faire d’ici</p>
	{/if}
{/snippet}

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<BackLink href="/admin/settings" />
	<div class="mb-6 lg:mb-8">
		<h1 class="text-2xl font-semibold text-foreground mb-2">Journal technique des paiements</h1>
		<p class="max-w-prose text-sm text-foreground-alt lg:text-base">
			Les paiements pour lesquels Stripe n’a pas encore répondu à l’application. Un client qui n’a pas fini de payer, ou qui a renoncé, y est
			aussi.
		</p>
	</div>

	{#if data.payments.length === 0}
		<div class="rounded-lg border border-border-card bg-background p-12 text-center">
			<CheckCircle2 size={48} class="mx-auto mb-4 text-green-700 dark:text-green-300" aria-hidden="true" />
			<h2 class="text-xl font-semibold text-foreground">Stripe a répondu pour tous les paiements</h2>
		</div>
	{:else}
		<p class="mb-4 text-sm text-foreground-alt">{data.payments.length} paiement{data.payments.length > 1 ? 's' : ''}</p>

		<SlidingBox label="Paiements" class="hidden rounded-lg border border-border-card bg-background lg:block">
			<table class="w-full text-sm">
				<thead class="border-b border-border-card bg-muted">
					<tr class="text-left text-xs font-semibold tracking-wider text-foreground-alt uppercase">
						<th class="px-3 py-3 xl:px-4">Paiement</th>
						<th class="px-3 py-3 xl:px-4">Réservation</th>
						<th class="px-3 py-3 xl:px-4">Statut</th>
						<th class="w-px px-3 py-3 xl:px-4"><span class="sr-only">Actions</span></th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.payments as payment (payment.id)}
						<tr class="align-top">
							<td class="max-w-56 min-w-36 px-3 py-3 xl:px-4">
								<p class="font-semibold text-foreground">{amount(payment)}</p>
								<p class="text-foreground-alt">{when(payment)}</p>
								<p class="font-mono text-xs break-all text-foreground-alt">{payment.stripePaymentIntentId}</p>
							</td>
							<td class="max-w-64 min-w-40 px-3 py-3 break-words xl:px-4">
								{#if payment.reservation}
									<a href="/admin/reservations/{payment.reservation.id}" class="font-medium text-foreground underline underline-offset-2">
										{payment.reservation.guestName}
									</a>
								{:else}
									—
								{/if}
								{@render meal(payment)}
							</td>
							<td class="max-w-64 px-3 py-3 break-words xl:px-4">
								{@render state(payment)}
								{#if payment.lastError}<p class="mt-1 text-foreground-alt">{why(payment)}</p>{/if}
							</td>
							<td class="px-3 py-3 text-right xl:px-4">{@render retry(payment)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</SlidingBox>

		<div class="space-y-3 lg:hidden">
			{#each data.payments as payment (payment.id)}
				{#snippet under()}
					<div class="mb-2 text-sm">{@render meal(payment)}</div>
					{@render state(payment)}
				{/snippet}
				{#snippet stripeId()}<span class="font-mono text-xs font-normal break-all">{payment.stripePaymentIntentId}</span>{/snippet}
				{#snippet actions()}{@render retry(payment)}{/snippet}
				<ValuesCard
					title={payment.reservation?.guestName ?? 'Sans réservation'}
					href={payment.reservation ? `/admin/reservations/${payment.reservation.id}` : undefined}
					{under}
					values={[
						{ name: 'Montant', value: amount(payment) },
						{ name: 'Date', value: when(payment) },
						...(payment.lastError ? [{ name: 'Erreur', value: why(payment), wide: true }] : []),
						{ name: 'Identifiant Stripe', value: stripeId, wide: true }
					]}
					{actions}
				/>
			{/each}
		</div>
	{/if}
</div>

<Question bind:this={question} />

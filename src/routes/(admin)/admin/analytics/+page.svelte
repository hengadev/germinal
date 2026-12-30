<script lang="ts">
	import {
		DollarSign,
		CreditCard,
		CheckCircle,
		XCircle,
		AlertCircle,
		Ticket,
		BarChart3,
		Calendar,
		Users,
		Download,
		Gift
	} from '@lucide/svelte';
	import SalesChart from '#lib/components/admin/SalesChart.svelte';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { analyticsFigures, formatAmounts } from '#lib/utils/analytics.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { PHONE_WEEKS_BEYOND_DAYS, salesByDay, salesByWeek, WEEKS_BEYOND_DAYS } from '#lib/utils/sales-days.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let selectedRange = $state<'7d' | '30d' | '90d' | 'all'>(data.range || '30d');

	function updateRange(range: typeof selectedRange) {
		selectedRange = range;
		const url = new URL(window.location.href);
		url.searchParams.set('range', range);
		window.location.href = url.toString();
	}

	function money(amount: number, currency: string): string {
		return formatCurrency(amount, currency, 'fr-FR');
	}

	function getStatusLabel(status: string): string {
		switch (status) {
			case 'succeeded': return 'Réussi';
			case 'failed': return 'Échoué';
			case 'refunded': return 'Remboursé';
			case 'partially_refunded': return 'Partiellement remboursé';
			case 'pending': return 'En attente';
			case 'processing': return 'En traitement';
			default: return status;
		}
	}

	/** One chart per currency, each with its own scale: two are never added up. */
	const charts = $derived.by(() => {
		// « Tout » has no first day of its own: it starts at the first sale.
		const from = data.period?.from ?? data.dailyRevenue[0]?.date;
		return [...new Set(data.dailyRevenue.map((day) => day.currency))].sort().map((currency) => {
			const days = salesByDay(data.dailyRevenue.filter((day) => day.currency === currency), from, data.today);
			return { currency, days, weeks: salesByWeek(days) };
		});
	});

	const ICONS: Record<string, typeof DollarSign> = {
		revenue: DollarSign,
		average: CreditCard,
		places: Ticket,
		successful: CheckCircle,
		failed: XCircle,
		'refund-rate': AlertCircle,
		'tickets-per-order': Users,
		comps: Gift
	};

	const metrics = $derived(
		analyticsFigures(data.metrics).map((figure) => ({
			icon: ICONS[figure.key],
			label: figure.name ?? figure.label,
			sub: figure.sub,
			href: figure.href,
			value: 'money' in figure ? formatAmounts(figure.money) : (figure.shown ?? figure.text)
		}))
	);
</script>

<svelte:head>
	<title>Analytiques · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-4 lg:py-8">
	<div class="mb-8">
		<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-2">
			<div>
				<h1 class="text-2xl font-semibold text-foreground mb-2">Analytiques</h1>
				<p class="text-muted-foreground">Revenus, paiements et métriques de performance</p>
			</div>
			<div class="flex flex-wrap items-center gap-3">
				<div class="flex items-center gap-1 bg-background rounded-lg border border-border-card p-1">
					{#each ['7d', '30d', '90d', 'all'] as const as range}
						<button
							onclick={() => updateRange(range)}
							aria-pressed={selectedRange === range}
							class="px-3 py-1.5 text-sm font-medium rounded-md transition-colors {selectedRange === range
								? 'bg-foreground text-background'
								: 'text-foreground-alt hover:opacity-90'}"
						>
							{range === 'all' ? 'Tout' : range === '7d' ? '7\u00a0j' : range === '30d' ? '30\u00a0j' : '90\u00a0j'}
						</button>
					{/each}
				</div>
				<a
					href="/admin/export/analytics?range={data.range}"
					target="_blank"
					rel="noopener noreferrer"
					class="inline-flex items-center gap-2 px-4 py-2 bg-background border border-border-input text-foreground-alt rounded-lg hover:bg-muted transition-colors font-medium text-sm whitespace-nowrap"
				>
					<Download size={16} />
					Télécharger le tableau (pour Excel)
				</a>
			</div>
		</div>
	</div>

	<!-- Metrics Grid -->
	<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4 mb-8">
		{#each metrics as metric}
			{@const Icon = metric.icon}
			<div class="min-w-0 bg-background rounded-lg border border-border-card p-3 sm:p-6 hover:shadow-mini transition-shadow">
				<div class="flex items-center justify-between mb-4">
					<div class="p-2 bg-muted rounded-lg">
						<Icon size={18} class="text-foreground-alt" />
					</div>
				</div>
				<div class="text-lg sm:text-2xl font-bold text-foreground mb-1 break-words">{metric.value}</div>
				<div class="text-sm font-medium text-foreground">{metric.label}</div>
				{#if metric.href}
					<a href={metric.href} class="flex min-h-11 lg:min-h-0 items-center text-xs text-foreground-alt underline mt-0.5">{metric.sub}</a>
				{:else}
					<div class="text-xs text-muted-foreground mt-0.5">{metric.sub}</div>
				{/if}
			</div>
		{/each}
	</div>

	<div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
		<!-- What was paid online over time -->
		<div class="min-w-0 bg-background rounded-lg border border-border-card p-4 sm:p-6">
			<div class="flex items-center justify-between mb-6">
				<div>
					<h2 class="text-lg font-semibold text-foreground">Payé en ligne au fil du temps</h2>
					<p class="text-sm text-muted-foreground">Au jour du paiement, remboursements déduits</p>
				</div>
				<BarChart3 size={20} class="text-muted-foreground" />
			</div>

			{#if charts.length === 0}
				<div class="flex items-center justify-center h-64 text-muted-foreground">
					<div class="text-center">
						<BarChart3 size={48} class="mx-auto mb-4 opacity-30" />
						<p class="text-sm">Pas de données pour cette période</p>
					</div>
				</div>
			{:else}
				<div class="space-y-8">
					{#each charts as chart (chart.currency)}
						{#if chart.days.length > WEEKS_BEYOND_DAYS}
							<SalesChart bars={chart.weeks} currency={chart.currency} by="week" />
						{:else if chart.days.length > PHONE_WEEKS_BEYOND_DAYS}
							<!-- A phone has less room: weeks, chosen by the style so that nothing is redrawn. -->
							<div class="max-lg:hidden"><SalesChart bars={chart.days} currency={chart.currency} by="day" /></div>
							<div class="lg:hidden"><SalesChart bars={chart.weeks} currency={chart.currency} by="week" /></div>
						{:else}
							<SalesChart bars={chart.days} currency={chart.currency} by="day" />
						{/if}
					{/each}
				</div>
			{/if}
		</div>

		<!-- Payment Status Breakdown -->
		<div class="bg-background rounded-lg border border-border-card p-6">
			<div class="flex items-center justify-between mb-6">
				<div>
					<h2 class="text-lg font-semibold text-foreground">Statut des paiements</h2>
					<p class="text-sm text-muted-foreground">Répartition sur la période sélectionnée</p>
				</div>
				<CreditCard size={20} class="text-muted-foreground" />
			</div>

			{#if data.paymentStatusBreakdown.length === 0}
				<div class="flex items-center justify-center h-64 text-muted-foreground">
					<div class="text-center">
						<CreditCard size={48} class="mx-auto mb-4 opacity-30" />
						<p class="text-sm">Pas de données disponibles</p>
					</div>
				</div>
			{:else}
				<div class="space-y-5">
					{#each data.paymentStatusBreakdown as status}
						<div>
							<div class="flex flex-wrap items-center justify-between gap-x-3 mb-2">
								<span class="text-sm font-medium text-foreground">{getStatusLabel(status.status)}</span>
								<div class="ml-auto flex items-center gap-4 text-sm whitespace-nowrap">
									<span class="text-muted-foreground">{status.count} paiement{status.count > 1 ? 's' : ''}</span>
									<span class="font-semibold text-foreground tabular-nums">{formatAmounts(status.amounts)}</span>
									<span class="text-muted-foreground w-10 text-right tabular-nums">{status.percentage.toFixed(0)}&nbsp;%</span>
								</div>
							</div>
							<div class="w-full bg-muted rounded-full h-1.5">
								<div
									class="h-1.5 rounded-full transition-all"
									style="width: {status.percentage}%; background: var(--foreground); opacity: {status.status === 'succeeded' ? '0.9' : status.status === 'failed' ? '0.35' : '0.55'}"
								></div>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>

	<!-- What was paid online for each Event -->
	<div class="bg-background rounded-lg border border-border-card p-6">
		<div class="flex items-center justify-between mb-6">
			<div>
				<h2 class="text-lg font-semibold text-foreground">Payé en ligne par événement</h2>
				<p class="text-sm text-muted-foreground">Les plus performants sur la période sélectionnée</p>
			</div>
			<Calendar size={20} class="text-muted-foreground" />
		</div>

		{#if data.eventRevenue.length === 0}
			<div class="flex items-center justify-center h-64 text-muted-foreground">
				<div class="text-center">
					<Calendar size={48} class="mx-auto mb-4 opacity-30" />
					<p class="text-sm">Pas de données pour cette période</p>
				</div>
			</div>
		{:else}
			<SlidingBox label="Payé en ligne par événement" class="hidden lg:block">
				<table class="w-full">
					<thead>
						<tr class="border-b border-border-card">
							<th class="pb-3 text-left text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								Événement
							</th>
							<th class="pb-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								Payé en ligne
							</th>
							<th class="pb-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								Places
							</th>
							<th class="pb-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider">
								Réservations
							</th>
							<th class="pb-3 text-right text-xs font-semibold text-muted-foreground uppercase tracking-wider w-32">
								Part
							</th>
						</tr>
					</thead>
					<tbody class="divide-y divide-border-card">
						{#each data.eventRevenue as event}
							<tr class="hover:bg-muted/50 transition-colors">
								<td class="py-3 pr-4">
									<div class="flex items-center gap-3">
										<span class="text-xs tabular-nums text-muted-foreground w-4">{event.rank}</span>
										<span class="font-medium text-foreground">{event.eventTitle}</span>
									</div>
								</td>
								<td class="py-3 text-right font-semibold text-foreground tabular-nums">
									{money(event.revenue, event.currency)}
								</td>
								<td class="py-3 text-right text-foreground-alt tabular-nums">
									{event.places}
								</td>
								<td class="py-3 text-right text-foreground-alt tabular-nums">
									{event.payments}
								</td>
								<td class="py-3">
									<div class="flex items-center justify-end gap-2">
										<div class="w-20 bg-muted rounded-full h-1">
											<div
												class="h-1 rounded-full"
												style="width: {event.share}%; background: var(--foreground); opacity: 0.7"
											></div>
										</div>
										<span class="text-xs text-muted-foreground tabular-nums w-10 text-right">{event.share}&nbsp;%</span>
									</div>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</SlidingBox>
			<div class="space-y-3 tabular-nums lg:hidden">
				{#each data.eventRevenue as event}
					<ValuesCard
						title={event.eventTitle}
						level={3}
						values={[
							{ name: 'Payé en ligne', value: money(event.revenue, event.currency), large: true },
							{ name: 'Part', value: `${event.share}\u00a0%` },
							{ name: 'Places', value: event.places },
							{ name: 'Réservations', value: event.payments },
							{ name: 'Rang', value: event.rank }
						]}
					/>
				{/each}
			</div>
		{/if}
	</div>
</div>

<script lang="ts">
	import { shortDate } from '#lib/utils/french-dates.ts';
	import { Download } from '@lucide/svelte';
	import type { PageData } from './$types';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';
	import { netMoney, totalOfEvents } from '#lib/utils/bilan.ts';
	import { formatCurrency } from '#lib/utils/currency.ts';

	let { data }: { data: PageData } = $props();

	const periods: { value: '3m' | '12m' | 'tout'; label: string }[] = [
		{ value: '3m', label: '3 mois' },
		{ value: '12m', label: '12 mois' },
		{ value: 'tout', label: 'Tout' }
	];

	const WEEKDAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];

	function percent(rate: number | null): string {
		if (rate === null) return '—';
		return new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 }).format(rate);
	}

	function money(amount: number, currency: string): string {
		return formatCurrency(amount, currency, 'fr-FR');
	}

	// The totals row: sums over the listed Events, money per currency.
	const totals = $derived(totalOfEvents(data.events.map((event) => event.summary)));
	const moneyTotals = $derived(
		data.events.reduce<Record<string, number>>((acc, event) => {
			for (const m of event.money) acc[m.currency] = (acc[m.currency] ?? 0) + netMoney(m);
			return acc;
		}, {})
	);

	const NOT_USED = 'Pointage non utilisé';

	/** How many Events a total rate is over. */
	function over(count: number): string {
		return `sur ${count} événement${count > 1 ? 's' : ''}`;
	}

	type Row = PageData['events'][number];

	const titleOf = (event: Row) => event.titleFr ?? event.titleEn ?? 'Sans titre';

	/** What a card keeps folded: the other columns of the table, in their order. */
	function rest(figures: Omit<typeof totals, 'fillRateEvents' | 'noShowRateEvents'>, checkInUsed: boolean) {
		return [
			{ name: 'Réservés', value: figures.booked },
			{ name: 'Arrivés', value: checkInUsed ? figures.arrived : NOT_USED },
			{ name: 'No-shows', value: checkInUsed ? figures.noShows : NOT_USED },
			{ name: 'Walk-ins', value: figures.walkInGuests },
			{ name: 'Invitations', value: figures.compGuests },
			{ name: 'Capacité', value: figures.capacity }
		];
	}

	const walkIns = (value: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(value);

	const lunchCells = $derived(data.averages.filter((c) => c.kind === 'lunch'));
	const dinnerCells = $derived(data.averages.filter((c) => c.kind === 'dinner'));
</script>

<svelte:head>
	<title>Bilan · Germinal Admin</title>
</svelte:head>

<div class="px-4 sm:px-6 lg:px-8 py-8">
	<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold text-foreground">Bilan</h1>
			<p class="text-sm text-muted-foreground mt-1">
				Les événements terminés : fréquentation, no-shows et argent, du plus récent au plus ancien.
			</p>
		</div>
		<a
			href="/admin/export/bilan?periode={data.periode}"
			class="inline-flex items-center gap-1 text-sm text-foreground-alt hover:text-foreground"
		>
			<Download size={14} /> Télécharger le tableau (pour Excel)
		</a>
	</div>

	<!-- Filtre de période -->
	<div class="flex gap-2 mb-6">
		{#each periods as p (p.value)}
			<a
				href="/admin/bilan?periode={p.value}"
				aria-pressed={data.periode === p.value}
				class="px-3 py-1.5 rounded-lg border text-sm transition-colors {data.periode === p.value
					? 'bg-foreground text-background border-foreground font-medium'
					: 'bg-background text-foreground-alt border-border-card hover:bg-muted'}"
			>
				{p.label}
			</a>
		{/each}
	</div>

	<!-- Tableau des événements -->
	<SlidingBox label="Bilan des événements" class="bg-background rounded-lg border border-border-card mb-6 hidden lg:block">
		<table class="w-full text-sm tabular-nums">
			<thead class="bg-muted border-b border-border-card">
				<tr>
					<th class="px-4 py-3 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Événement</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Réservés</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Arrivés</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">No-shows</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Walk-ins</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Invitations</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Capacité</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Remplissage</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">No-show</th>
					<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider whitespace-nowrap">Argent</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border-card">
				{#each data.events as event (event.id)}
					<tr class="hover:bg-muted transition-colors">
						<td class="px-4 py-3">
							<a href="/admin/events/{event.id}#bilan" class="font-medium text-foreground hover:underline">
								{titleOf(event)}
							</a>
							<div class="text-xs text-muted-foreground">Terminé le {shortDate(event.lastSeatingEnd, event.timeZone)}</div>
						</td>
						<td class="px-4 py-3 text-right text-foreground">{event.summary.booked}</td>
						{#if event.summary.checkInUsed}
							<td class="px-4 py-3 text-right text-foreground">{event.summary.arrived}</td>
							<td class="px-4 py-3 text-right text-foreground">{event.summary.noShows}</td>
						{:else}
							<td colspan="2" class="px-4 py-3 text-right text-foreground-alt whitespace-nowrap">{NOT_USED}</td>
						{/if}
						<td class="px-4 py-3 text-right text-foreground-alt">{event.summary.walkInGuests}</td>
						<td class="px-4 py-3 text-right text-foreground-alt">{event.summary.compGuests}</td>
						<td class="px-4 py-3 text-right text-foreground-alt">{event.summary.capacity ?? '—'}</td>
						<td class="px-4 py-3 text-right text-foreground">{percent(event.summary.fillRate)}</td>
						<td class="px-4 py-3 text-right text-foreground">{percent(event.summary.noShowRate)}</td>
						<td class="px-4 py-3 text-right text-foreground whitespace-nowrap">
							{#if event.money.length > 0}
								{#each event.money as m (m.currency)}
									<div>{money(netMoney(m), m.currency)}</div>
								{/each}
							{:else}
								—
							{/if}
						</td>
					</tr>
				{:else}
					<tr>
						<td colspan="10" class="px-4 py-8 text-center text-sm text-muted-foreground">
							Aucun événement terminé sur cette période.
						</td>
					</tr>
				{/each}
			</tbody>
			{#if data.events.length > 0}
				<tfoot class="border-t border-border-card bg-muted">
					<tr class="font-bold text-foreground">
						<td class="px-4 py-3">Total</td>
						<td class="px-4 py-3 text-right">{totals.booked}</td>
						<td class="px-4 py-3 text-right">{totals.arrived}</td>
						<td class="px-4 py-3 text-right">{totals.noShows ?? '—'}</td>
						<td class="px-4 py-3 text-right">{totals.walkInGuests}</td>
						<td class="px-4 py-3 text-right">{totals.compGuests}</td>
						<td class="px-4 py-3 text-right">{totals.capacity ?? '—'}</td>
						<td class="px-4 py-3 text-right align-top whitespace-nowrap">
							{percent(totals.fillRate)}
							{#if totals.fillRateEvents > 0}
								<div class="text-xs font-normal text-foreground-alt">{over(totals.fillRateEvents)}</div>
							{/if}
						</td>
						<td class="px-4 py-3 text-right align-top whitespace-nowrap">
							{percent(totals.noShowRate)}
							{#if totals.noShowRateEvents > 0}
								<div class="text-xs font-normal text-foreground-alt">{over(totals.noShowRateEvents)}</div>
							{/if}
						</td>
						<td class="px-4 py-3 text-right whitespace-nowrap">
							{#each Object.entries(moneyTotals) as [currency, amount] (currency)}
								<div>{money(amount, currency)}</div>
							{/each}
						</td>
					</tr>
				</tfoot>
			{/if}
		</table>
	</SlidingBox>

	<div class="space-y-3 mb-6 tabular-nums lg:hidden">
		{#each data.events as event (event.id)}
			{#snippet under()}
				<p class="text-xs text-muted-foreground">Terminé le {shortDate(event.lastSeatingEnd, event.timeZone)}</p>
			{/snippet}
			{#snippet eventMoney()}
				{#each event.money as m (m.currency)}
					<div>{money(netMoney(m), m.currency)}</div>
				{:else}
					—
				{/each}
			{/snippet}
			<ValuesCard
				title={titleOf(event)}
				href="/admin/events/{event.id}#bilan"
				{under}
				values={[
					{ name: 'Argent', value: eventMoney, large: true },
					{ name: 'Remplissage', value: percent(event.summary.fillRate), large: true }
				]}
				folded={[...rest(event.summary, event.summary.checkInUsed), { name: 'No-show', value: percent(event.summary.noShowRate) }]}
			/>
		{:else}
			<p class="rounded-lg border border-border-card bg-background px-4 py-8 text-center text-sm text-muted-foreground">Aucun événement terminé sur cette période.</p>
		{/each}
		{#if data.events.length > 0}
			{#snippet totalMoney()}
				{#each Object.entries(moneyTotals) as [currency, amount] (currency)}
					<div>{money(amount, currency)}</div>
				{:else}
					—
				{/each}
			{/snippet}
			{#snippet fillRate()}
				{percent(totals.fillRate)}
				{#if totals.fillRateEvents > 0}
					<div class="text-xs font-normal text-foreground-alt">{over(totals.fillRateEvents)}</div>
				{/if}
			{/snippet}
			{#snippet noShowRate()}
				{percent(totals.noShowRate)}
				{#if totals.noShowRateEvents > 0}
					<div class="text-xs font-normal text-foreground-alt">{over(totals.noShowRateEvents)}</div>
				{/if}
			{/snippet}
			<ValuesCard
				title="Total"
				values={[
					{ name: 'Argent', value: totalMoney, large: true },
					{ name: 'Remplissage', value: fillRate, large: true }
				]}
				folded={[...rest(totals, true), { name: 'No-show', value: noShowRate }]}
			/>
		{/if}
	</div>

	<!-- Moyennes : Service × jour de la semaine -->
	<div class="bg-background rounded-lg border border-border-card overflow-hidden">
		<div class="px-6 py-4 border-b border-border-card">
			<h2 class="text-base font-semibold text-foreground">Moyennes</h2>
			<p class="text-sm text-muted-foreground">
				Taux de no-show et walk-ins par service et jour de la semaine, pondérés par les personnes.
				Une case reste vide sous 3 séances. Les événements sans aucune arrivée n’y sont pas.
			</p>
		</div>
		<div class="hidden lg:block">
			<table class="w-full text-sm tabular-nums">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-4 py-3 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Service</th>
						<th class="px-4 py-3 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Jour</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Séances</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">No-show</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Walk-ins / séance</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each [{ kind: 'lunch', label: 'Déjeuner', cells: lunchCells }, { kind: 'dinner', label: 'Dîner', cells: dinnerCells }] as service (service.kind)}
						{#each service.cells as cell (cell.kind + cell.weekday)}
							<tr class="hover:bg-muted transition-colors">
								<td class="px-4 py-3 text-foreground-alt">{service.label}</td>
								<td class="px-4 py-3 text-foreground">{WEEKDAYS[cell.weekday]}</td>
								<td class="px-4 py-3 text-right text-foreground-alt">{cell.seatings}</td>
								<td class="px-4 py-3 text-right text-foreground">{cell.noShowRate === null ? '' : percent(cell.noShowRate)}</td>
								<td class="px-4 py-3 text-right text-foreground">{cell.walkInsPerSeating === null ? '' : walkIns(cell.walkInsPerSeating)}</td>
							</tr>
						{:else}
							<tr>
								<td class="px-4 py-4 text-sm text-muted-foreground" colspan="5">
									Pas de {service.label.toLowerCase()} terminé sur cette période.
								</td>
							</tr>
						{/each}
					{/each}
				</tbody>
			</table>
		</div>
		<div class="space-y-3 p-3 tabular-nums lg:hidden">
			{#each [{ label: 'Déjeuner', cells: lunchCells }, { label: 'Dîner', cells: dinnerCells }] as service (service.label)}
				{#each service.cells as cell (cell.weekday)}
					<ValuesCard
						title="{service.label} · {WEEKDAYS[cell.weekday]}"
						level={3}
						values={[
							{ name: 'No-show', value: cell.noShowRate === null ? null : percent(cell.noShowRate), large: true },
							{ name: 'Walk-ins / séance', value: cell.walkInsPerSeating === null ? null : walkIns(cell.walkInsPerSeating) },
							{ name: 'Séances', value: cell.seatings }
						]}
					/>
				{:else}
					<p class="py-1 text-sm text-muted-foreground">Pas de {service.label.toLowerCase()} terminé sur cette période.</p>
				{/each}
			{/each}
		</div>
	</div>
</div>

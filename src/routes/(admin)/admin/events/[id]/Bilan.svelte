<script lang="ts">
	/**
	 * « Bilan » (issue 057): the Event's attendance table (moved from the
	 * Réservations tab, issue 024) and its money per currency. Read-only:
	 * no form, nothing for the editor to save. Provisional before the
	 * Event is over, final after.
	 */
	import { capital, hourOf, longDay, PARIS } from '#lib/utils/french-dates.ts';
	import { Clock, BadgeCheck, Undo2, Wallet } from '@lucide/svelte';
	import { formatCurrency } from '#lib/utils/currency.ts';
	import { paymentWayOf } from '#lib/utils/pricing.ts';
	import SlidingBox from '#lib/components/admin/SlidingBox.svelte';
	import ValuesCard from '#lib/components/admin/ValuesCard.svelte';

	interface AttendanceCategory {
		parties: number;
		guests: number;
	}
	interface SeatingAttendanceRow {
		id: string;
		startTime: string;
		booked: number;
		arrived: number;
		noShows: number;
		walkIns: AttendanceCategory;
		comps: AttendanceCategory;
	}
	interface CurrencyMoney {
		currency: string;
		depositsKept: number;
		refunds: number;
		balancesCollected: number;
	}
	interface Props {
		data: {
			event: any;
			attendance?: {
				days: {
					date: string;
					services: {
						kind: 'lunch' | 'dinner';
						seatings: SeatingAttendanceRow[];
					}[];
				}[];
				totals: {
					booked: number;
					arrived: number;
					noShows: number;
					walkIns: AttendanceCategory;
					comps: AttendanceCategory;
				};
			} | null;
			over?: boolean;
			money?: CurrencyMoney[];
		};
	}

	let { data }: Props = $props();

	const formatSeatingTime = (startTime: string) =>
		hourOf(startTime, data.event?.timeZone ?? PARIS);

	// Paid entirely online, what was kept is no Deposit: it is said as on Analytiques.
	const keptLabel = $derived(
		paymentWayOf({ type: data.event?.depositType, value: data.event?.depositValue }) === 'online'
			? 'Payé en ligne'
			: 'Acomptes conservés'
	);

	// As on the page Bilan: once it is over without a single arrival, nobody can tell who came.
	const checkInUsed = $derived(!data.over || (data.attendance?.totals.arrived ?? 0) > 0);

	const tables = (category: AttendanceCategory) => `${category.parties} · ${category.guests}`;

	/** The columns of the table that a card says, in their order. */
	function figures(row: { booked: number; walkIns: AttendanceCategory; comps: AttendanceCategory }, arrived: number | string, noShows: number | string) {
		return [
			{ name: 'Réservés', value: row.booked, large: true },
			{ name: 'Arrivés', value: arrived, large: true },
			{ name: 'No-shows', value: noShows },
			{ name: 'Walk-ins', value: tables(row.walkIns) },
			{ name: 'Invitations', value: tables(row.comps) }
		];
	}

	const serviceName = (kind: 'lunch' | 'dinner') => (kind === 'lunch' ? 'Déjeuner' : 'Dîner');

	function money(amount: number, currency: string): string {
		return formatCurrency(amount, currency, 'fr-FR');
	}
</script>

<!-- L'état des comptes : provisoire tant que l'événement n'est pas terminé -->
{#if data.over}
	<div class="flex items-center gap-2 mb-6 text-sm text-muted-foreground">
		<BadgeCheck size={16} class="text-foreground-alt shrink-0" />
		Événement terminé : les comptes ci-dessous sont définitifs.</div>
{:else}
	<div class="flex items-center gap-2 mb-6 text-sm text-muted-foreground">
		<Clock size={16} class="shrink-0" />
		L'événement n'est pas encore terminé : les comptes ci-dessous sont provisoires.</div>
{/if}

<!-- Fréquentation (issue 024), désormais dans le Bilan -->
{#if data.attendance && data.attendance.days.length > 0}
	<div class="bg-background rounded-lg border border-border-card overflow-hidden mb-6">
		<div class="px-6 py-4 border-b border-border-card">
			<h2 class="text-base font-semibold text-foreground">Fréquentation</h2>
			<p class="text-sm text-muted-foreground">Comptes par séance. Walk-ins et invitations : tables · personnes.</p>
		</div>
		<SlidingBox label="Fréquentation" class="hidden lg:block">
			<table class="w-full text-sm tabular-nums">
				<thead class="bg-muted border-b border-border-card">
					<tr>
						<th class="px-4 py-3 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Jour</th>
						<th class="px-4 py-3 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Service</th>
						<th class="px-4 py-3 text-left text-xs font-semibold text-foreground-alt uppercase tracking-wider">Séance</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Réservés</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Arrivés</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">No-shows</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Walk-ins</th>
						<th class="px-4 py-3 text-right text-xs font-semibold text-foreground-alt uppercase tracking-wider">Invitations</th>
					</tr>
				</thead>
				<tbody class="divide-y divide-border-card">
					{#each data.attendance.days as day (day.date)}
						{@const daySeatingCount = day.services.reduce((n, s) => n + s.seatings.length, 0)}
						{#each day.services as service, serviceIndex (service.kind)}
							{#each service.seatings as seating, seatingIndex (seating.id)}
								<tr class="hover:bg-muted transition-colors">
									{#if serviceIndex === 0 && seatingIndex === 0}
										<td rowspan={daySeatingCount} class="px-4 py-3 align-top font-medium text-foreground">{capital(longDay(day.date))}</td>
									{/if}
									{#if seatingIndex === 0}
										<td rowspan={service.seatings.length} class="px-4 py-3 align-top text-foreground-alt">{serviceName(service.kind)}</td>
									{/if}
									<td class="px-4 py-3 text-foreground-alt">{formatSeatingTime(seating.startTime)}</td>
									<td class="px-4 py-3 text-right text-foreground">{seating.booked}</td>
									<td class="px-4 py-3 text-right text-foreground">{checkInUsed ? seating.arrived : '—'}</td>
									<td class="px-4 py-3 text-right text-foreground">{checkInUsed ? seating.noShows : '—'}</td>
									<td class="px-4 py-3 text-right text-foreground-alt whitespace-nowrap">{tables(seating.walkIns)}</td>
									<td class="px-4 py-3 text-right text-foreground-alt whitespace-nowrap">{tables(seating.comps)}</td>
								</tr>
							{/each}
						{/each}
					{/each}
				</tbody>
				<tfoot class="border-t border-border-card bg-muted">
					<tr class="font-bold text-foreground">
						<td colspan="3" class="px-4 py-3">Total événement</td>
						<td class="px-4 py-3 text-right">{data.attendance.totals.booked}</td>
						{#if checkInUsed}
							<td class="px-4 py-3 text-right">{data.attendance.totals.arrived}</td>
							<td class="px-4 py-3 text-right">{data.attendance.totals.noShows}</td>
						{:else}
							<td colspan="2" class="px-4 py-3 text-right whitespace-nowrap">Pointage non utilisé</td>
						{/if}
						<td class="px-4 py-3 text-right whitespace-nowrap">{tables(data.attendance.totals.walkIns)}</td>
						<td class="px-4 py-3 text-right whitespace-nowrap">{tables(data.attendance.totals.comps)}</td>
					</tr>
				</tfoot>
			</table>
		</SlidingBox>
		<div class="space-y-3 p-3 tabular-nums lg:hidden">
			{#each data.attendance.days as day (day.date)}
				{#each day.services as service (service.kind)}
					{#each service.seatings as seating (seating.id)}
						<ValuesCard
							title="{capital(longDay(day.date))} · {formatSeatingTime(seating.startTime)}"
							level={3}
							values={[
								{ name: 'Service', value: serviceName(service.kind), wide: true },
								...figures(seating, checkInUsed ? seating.arrived : '—', checkInUsed ? seating.noShows : '—')
							]}
						/>
					{/each}
				{/each}
			{/each}
			<ValuesCard
				title="Total événement"
				level={3}
				values={figures(
					data.attendance.totals,
					checkInUsed ? data.attendance.totals.arrived : 'Pointage non utilisé',
					checkInUsed ? data.attendance.totals.noShows : 'Pointage non utilisé'
				)}
			/>
		</div>
	</div>
{:else}
	<p class="text-sm text-muted-foreground mb-6">Aucune séance : pas de fréquentation à compter.</p>
{/if}

<!-- Argent (issue 057) : par devise -->
<div class="bg-background rounded-lg border border-border-card overflow-hidden">
	<div class="px-6 py-4 border-b border-border-card">
		<h2 class="text-base font-semibold text-foreground">Argent</h2>
		<p class="text-sm text-muted-foreground">{keptLabel}, remboursements et Soldes encaissés, par devise.</p>
	</div>
	{#if data.money && data.money.length > 0}
		<div class="divide-y divide-border-card">
			{#each data.money as m (m.currency)}
				<div class="px-6 py-4">
					<h3 class="text-sm font-semibold text-foreground mb-3">{m.currency}</h3>
					<dl class="grid grid-cols-1 sm:grid-cols-3 gap-3">
						<div class="rounded-lg border border-border-card p-3">
							<dt class="flex items-center gap-1.5 text-xs text-muted-foreground mb-1"><Wallet size={13} class="shrink-0" /> {keptLabel}</dt>
							<dd class="text-base font-semibold text-foreground tabular-nums">{money(m.depositsKept, m.currency)}</dd>
						</div>
						<div class="rounded-lg border border-border-card p-3">
							<dt class="flex items-center gap-1.5 text-xs text-muted-foreground mb-1"><Undo2 size={13} class="shrink-0" /> Remboursements</dt>
							<dd class="text-base font-semibold text-foreground tabular-nums">{money(m.refunds, m.currency)}</dd>
						</div>
						<div class="rounded-lg border border-border-card p-3">
							<dt class="flex items-center gap-1.5 text-xs text-muted-foreground mb-1"><BadgeCheck size={13} class="shrink-0" /> Soldes encaissés</dt>
							<dd class="text-base font-semibold text-foreground tabular-nums">{money(m.balancesCollected, m.currency)}</dd>
						</div>
					</dl>
				</div>
			{/each}
		</div>
	{:else}
		<p class="px-6 py-4 text-sm text-muted-foreground">Aucun paiement ni Solde encaissé pour l'instant.</p>
	{/if}
</div>

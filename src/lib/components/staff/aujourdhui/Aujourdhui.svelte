<script lang="ts">
	/**
	 * « Aujourd'hui » (issue 056) : le Jour en cours en chiffres — attendus,
	 * arrivés, à venir, No-shows des séances terminées, Walk-ins, invitations
	 * et places restantes, par séance et par service, totaux du Jour en tête.
	 * Aucune donnée nominative : des compteurs seulement. La page est relue
	 * par le layout Staff, comme celles des autres onglets.
	 */
	import type { Snippet } from 'svelte';

	type Totals = {
		booked: number;
		arrived: number;
		stillToCome: number;
		noShows: number;
		walkIns: { parties: number; guests: number };
		comps: { parties: number; guests: number };
	};
	type Seating = Totals & {
		id: string;
		startTime: string;
		endTime: string;
		ended: boolean;
		totalCapacity: number | null;
		seatsLeft: number | null;
	};
	type Service = { kind: 'lunch' | 'dinner'; seatings: Seating[]; totals: Totals };

	let {
		attendance,
		timeZone,
		upToDate
	}: {
		attendance: { date: string; services: Service[]; totals: Totals };
		timeZone: string;
		/** « À jour à … », next to the counters. */
		upToDate?: Snippet;
	} = $props();

	const several = (count: number, one: string) => `${count} ${one}${count > 1 ? 's' : ''}`;

	/** Everyone expected, where part of them come from, then where they are. */
	function figuresOf(t: Totals) {
		const origins = [
			t.walkIns.guests > 0 && several(t.walkIns.guests, 'walk-in'),
			t.comps.guests > 0 && several(t.comps.guests, 'invitation')
		]
			.filter(Boolean)
			.join(' et ');
		return [
			`Attendus ${t.booked}${origins && `, dont ${origins}`}`,
			`Arrivés ${t.arrived}`,
			`À venir ${t.stillToCome}`,
			t.noShows > 0 && `No-shows ${t.noShows}`
		].filter(Boolean);
	}

	/** « 12 h 00 », sur l'horloge de l'événement. */
	function timeLabel(iso: string): string {
		const parts = new Intl.DateTimeFormat('fr-FR', {
			hour: 'numeric',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone
		}).formatToParts(new Date(iso));
		const hour = parts.find((p) => p.type === 'hour')?.value ?? '';
		const minute = parts.find((p) => p.type === 'minute')?.value ?? '';
		return `${Number(hour)} h ${minute}`;
	}

	const serviceLabel = (kind: 'lunch' | 'dinner') => (kind === 'lunch' ? 'Déjeuner' : 'Dîner');
</script>

<!-- A line breaks between two figures, never inside « No-shows 4 ». -->
{#snippet figures(t: Totals)}
	{#each figuresOf(t) as figure, i (i)}{i > 0 ? ' · ' : ''}<span class={i > 0 ? 'whitespace-nowrap' : ''}>{figure}</span>{/each}
{/snippet}

<div class="space-y-4">
	<!-- Totaux du Jour -->
	<section aria-label="Totaux du jour" class="rounded-lg border border-border-card bg-background p-4">
		<div class="flex items-center justify-between gap-3">
			<h2 class="text-sm font-semibold text-foreground">Totaux du jour</h2>
			{@render upToDate?.()}
		</div>
		<p class="mt-2 text-sm font-medium text-foreground tabular-nums">{@render figures(attendance.totals)}</p>
	</section>

	{#if attendance.services.length === 0}
		<div class="rounded-lg border border-border-card bg-background p-8 text-center">
			<p class="text-muted-foreground">Aucun service ce jour.</p>
		</div>
	{/if}

	{#each attendance.services as service (service.kind)}
		<section
			aria-label="{serviceLabel(service.kind)} : totaux"
			class="rounded-lg border border-border-card bg-background p-4"
		>
			<h2 class="text-sm font-semibold text-foreground">{serviceLabel(service.kind)}</h2>
			<p class="mt-1 text-sm text-foreground-alt tabular-nums">{@render figures(service.totals)}</p>
			<ul class="mt-3 space-y-3">
				{#each service.seatings as seating (seating.id)}
					<li class="rounded-lg border border-border-card bg-background px-3 py-2.5">
						<div class="flex items-baseline justify-between gap-2">
							<p class="text-sm font-semibold text-foreground">
								{timeLabel(seating.startTime)}
								{#if seating.ended}<span class="ml-1 font-normal text-muted-foreground">terminée</span>{/if}
							</p>
							{#if seating.seatsLeft !== null}
								<p class="text-sm font-semibold tabular-nums {seating.seatsLeft < 0 ? 'text-red-700 dark:text-red-300' : 'text-foreground'}">
									{seating.seatsLeft < 0
										? `${several(-seating.seatsLeft, 'personne')} de trop`
										: `${several(seating.seatsLeft, 'place')} ${seating.seatsLeft > 1 ? 'restantes' : 'restante'}`}
								</p>
							{/if}
						</div>
						<p class="mt-1.5 text-sm text-foreground tabular-nums">{@render figures(seating)}</p>
					</li>
				{/each}
			</ul>
		</section>
	{/each}
</div>
